import {
  billingPlanFeatures,
  organizationCommercialGrants,
  subscriptions,
  type AppDatabase,
} from "@verasjuris/database";
import { getCommercialSku } from "@verasjuris/validation";
import { and, desc, eq, gt, inArray, isNull, or, like } from "drizzle-orm";

const ACTIVE_SUBSCRIPTION_STATUSES = ["trialing", "active"] as const;

export type EntitlementLimitType =
  | "boolean"
  | "count"
  | "amount_cents"
  | "unlimited"
  | "storage"
  | "rate"
  | "credit"
  | "currency";

export type EntitlementCheck = {
  featureKey: string;
  allowed: boolean;
  limitType: EntitlementLimitType | null;
  limitValue: number | null;
  subscriptionId: string | null;
  planId: string | null;
  planVersionId: string | null;
  reason: string;
};

/**
 * Fonte única de feature gates por plano.
 * Nunca espalhar `plan === PRO` — sempre passar por aqui.
 * Limit types: boolean | count | amount_cents | unlimited | storage | rate | credit | currency.
 */
export class EntitlementService {
  constructor(private readonly db: AppDatabase) {}

  async getActiveSubscription(input: { organizationId?: string | null; userId?: string | null }) {
    const filters = [inArray(subscriptions.status, [...ACTIVE_SUBSCRIPTION_STATUSES])];
    if (input.organizationId) {
      filters.push(eq(subscriptions.organizationId, input.organizationId));
    } else if (input.userId) {
      filters.push(eq(subscriptions.userId, input.userId));
    } else {
      return null;
    }

    return this.db.query.subscriptions.findFirst({
      where: and(...filters),
      orderBy: [desc(subscriptions.createdAt)],
    });
  }

  async checkFeature(input: {
    organizationId?: string | null;
    userId?: string | null;
    featureKey: string;
  }): Promise<EntitlementCheck> {
    const subscription = await this.getActiveSubscription(input);
    const planCheck = subscription
      ? await this.checkPlanFeature(subscription, input.featureKey)
      : null;

    const grantCheck = input.organizationId
      ? await this.checkCommercialGrant(input.organizationId, input.featureKey)
      : null;

    // Additive: commercial grants after payment can unlock features beyond (or without) plan.
    if (planCheck?.allowed && grantCheck?.allowed) {
      return mergeEntitlementChecks(input.featureKey, planCheck, grantCheck);
    }
    if (planCheck?.allowed) return planCheck;
    if (grantCheck?.allowed) return grantCheck;

    if (planCheck) return planCheck;
    if (grantCheck) return grantCheck;

    return {
      featureKey: input.featureKey,
      allowed: false,
      limitType: null,
      limitValue: null,
      subscriptionId: null,
      planId: null,
      planVersionId: null,
      reason: "no_active_subscription",
    };
  }

  private async checkPlanFeature(
    subscription: typeof subscriptions.$inferSelect,
    featureKey: string,
  ): Promise<EntitlementCheck> {
    const feature = await this.db.query.billingPlanFeatures.findFirst({
      where: and(
        eq(billingPlanFeatures.planId, subscription.planId),
        eq(billingPlanFeatures.featureKey, featureKey),
        or(
          eq(billingPlanFeatures.planVersionId, subscription.planVersionId),
          isNull(billingPlanFeatures.planVersionId),
        ),
      ),
      orderBy: [desc(billingPlanFeatures.createdAt)],
    });

    if (!feature) {
      return {
        featureKey,
        allowed: false,
        limitType: null,
        limitValue: null,
        subscriptionId: subscription.id,
        planId: subscription.planId,
        planVersionId: subscription.planVersionId,
        reason: "feature_not_in_plan",
      };
    }

    const limitType = feature.limitType as EntitlementLimitType;

    if (limitType === "boolean") {
      const allowed = feature.limitValue === null || feature.limitValue > 0;
      return {
        featureKey,
        allowed,
        limitType,
        limitValue: feature.limitValue,
        subscriptionId: subscription.id,
        planId: subscription.planId,
        planVersionId: subscription.planVersionId,
        reason: allowed ? "ok" : "boolean_disabled",
      };
    }

    if (limitType === "unlimited") {
      return {
        featureKey,
        allowed: true,
        limitType,
        limitValue: null,
        subscriptionId: subscription.id,
        planId: subscription.planId,
        planVersionId: subscription.planVersionId,
        reason: "ok",
      };
    }

    return {
      featureKey,
      allowed: true,
      limitType,
      limitValue: feature.limitValue,
      subscriptionId: subscription.id,
      planId: subscription.planId,
      planVersionId: subscription.planVersionId,
      reason: "ok_with_limit",
    };
  }

  private async checkCommercialGrant(
    organizationId: string,
    featureKey: string,
  ): Promise<EntitlementCheck | null> {
    const now = new Date();
    const grants = await this.db.query.organizationCommercialGrants.findMany({
      where: and(
        eq(organizationCommercialGrants.organizationId, organizationId),
        eq(organizationCommercialGrants.featureKey, featureKey),
        eq(organizationCommercialGrants.status, "active"),
        eq(organizationCommercialGrants.active, true),
        or(
          isNull(organizationCommercialGrants.expiresAt),
          gt(organizationCommercialGrants.expiresAt, now),
        ),
      ),
    });
    const free = freePlanFeature(featureKey);
    if (grants.length === 0 && !free) return null;

    const result = (
      limitType: EntitlementLimitType,
      limitValue: number | null,
      allowed: boolean,
      reason: string,
    ): EntitlementCheck => ({
      featureKey,
      allowed,
      limitType,
      limitValue,
      subscriptionId: null,
      planId: null,
      planVersionId: null,
      reason,
    });
    // Nenhum plano pago limita clientes ou casos: esse teto é só do gratuito.
    if (
      grants.length === 0 &&
      FREE_ONLY_LIMITS.has(featureKey) &&
      (await activePlanSkus(this.db, organizationId)).length > 0
    ) {
      return result("unlimited", null, true, "paid_plan_unlimited");
    }
    if (grants.length === 0) return result(free!.limitType, free!.limitValue, true, "free_plan");
    if (grants.some((grant) => grant.limitType === "unlimited")) {
      return result("unlimited", null, true, "commercial_grant_ok");
    }
    const limitType = grants[0]!.limitType as EntitlementLimitType;
    if (limitType === "boolean") {
      const allowed = grants.some((grant) => grant.limitValue === null || grant.limitValue > 0);
      return result(
        limitType,
        allowed ? 1 : 0,
        allowed,
        allowed ? "commercial_grant_ok" : "commercial_grant_disabled",
      );
    }
    // A renovação cria um direito novo antes de o anterior vencer: dentro do mesmo produto vale o
    // maior. Entre produtos, adicional soma ao plano.
    const bySku = new Map<string, number>();
    for (const grant of grants) {
      if (grant.limitValue === null) return result("unlimited", null, true, "commercial_grant_ok");
      bySku.set(grant.skuCode, Math.max(bySku.get(grant.skuCode) ?? 0, grant.limitValue));
    }
    let plan = free?.limitValue ?? 0;
    let extra = 0;
    for (const [sku, value] of bySku) {
      if (sku.startsWith("PLAN_")) plan = Math.max(plan, value);
      else extra += value;
    }
    return result(limitType, plan + extra, true, "commercial_grant_ok_with_limit");
  }

  /**
   * Convenience: check numeric quota (count/storage/rate/credit/currency/amount_cents).
   * Owners are never blocked solely by seat/member quotas (caller must pass isOwner).
   */
  async checkQuota(input: {
    organizationId?: string | null;
    userId?: string | null;
    featureKey: string;
    currentUsage: number;
    isOwner?: boolean;
  }): Promise<EntitlementCheck & { remaining: number | null; exceeded: boolean }> {
    const base = await this.checkFeature(input);
    if (!base.allowed) {
      return { ...base, remaining: null, exceeded: true };
    }
    if (base.limitType === "unlimited" || base.limitType === "boolean") {
      return { ...base, remaining: null, exceeded: false };
    }
    if (base.limitValue === null) {
      return { ...base, remaining: null, exceeded: false };
    }
    // Seat/member entitlements must not lock out organization owners.
    if (input.isOwner && (input.featureKey === "seats" || input.featureKey === "users")) {
      return {
        ...base,
        remaining: Math.max(0, base.limitValue - input.currentUsage),
        exceeded: false,
        reason: "owner_exempt_from_seat_block",
      };
    }
    const remaining = base.limitValue - input.currentUsage;
    const exceeded = remaining < 0;
    return {
      ...base,
      remaining: Math.max(0, remaining),
      exceeded,
      allowed: !exceeded,
      reason: exceeded ? "quota_exceeded" : base.reason,
    };
  }

  async listPlanFeatures(planId: string, planVersionId?: string | null) {
    return this.db.query.billingPlanFeatures.findMany({
      where: and(
        eq(billingPlanFeatures.planId, planId),
        planVersionId
          ? or(
              eq(billingPlanFeatures.planVersionId, planVersionId),
              isNull(billingPlanFeatures.planVersionId),
            )
          : undefined,
      ),
    });
  }
}

const FREE_ONLY_LIMITS = new Set(["clients.active", "matters.active"]);

/** Planos pagos que a organização tem hoje. */
export async function activePlanSkus(
  db: Pick<AppDatabase, "selectDistinct">,
  organizationId: string,
): Promise<string[]> {
  const rows = await db
    .selectDistinct({ sku: organizationCommercialGrants.skuCode })
    .from(organizationCommercialGrants)
    .where(
      and(
        eq(organizationCommercialGrants.organizationId, organizationId),
        like(organizationCommercialGrants.skuCode, "PLAN\\_%"),
        eq(organizationCommercialGrants.status, "active"),
        eq(organizationCommercialGrants.active, true),
        or(
          isNull(organizationCommercialGrants.expiresAt),
          gt(organizationCommercialGrants.expiresAt, new Date()),
        ),
      ),
    );
  return rows.map((row) => row.sku);
}

/** Quem não assina nada usa os limites do plano gratuito do catálogo. */
function freePlanFeature(featureKey: string) {
  const feature = getCommercialSku("PLAN_PROFISSIONAL_LIVRE")?.entitlements?.find(
    (item) => item.featureKey === featureKey,
  );
  return feature?.limitValue == null
    ? null
    : { limitType: feature.limitType as EntitlementLimitType, limitValue: feature.limitValue };
}

/** Prefer unlimited / higher numeric limit when plan + commercial grant both apply. */
function mergeEntitlementChecks(
  featureKey: string,
  plan: EntitlementCheck,
  grant: EntitlementCheck,
): EntitlementCheck {
  if (plan.limitType === "unlimited" || grant.limitType === "unlimited") {
    return {
      ...plan,
      featureKey,
      allowed: true,
      limitType: "unlimited",
      limitValue: null,
      reason: "ok_merged_unlimited",
    };
  }
  const planVal = plan.limitValue ?? 0;
  const grantVal = grant.limitValue ?? 0;
  const useGrant = grantVal > planVal;
  return {
    ...(useGrant ? grant : plan),
    featureKey,
    allowed: true,
    subscriptionId: plan.subscriptionId,
    planId: plan.planId,
    planVersionId: plan.planVersionId,
    reason: "ok_merged_max_limit",
  };
}
