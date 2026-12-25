import type { SessionAccount } from "@verasjuris/auth";
import type { AppDatabase } from "@verasjuris/database";
import { enterpriseSlas, organizationSecurityPolicies } from "@verasjuris/database";
import { eq } from "drizzle-orm";
import { requireOrganizationPermission } from "../auth/routes.js";

export class EnterpriseService {
  constructor(private readonly db: AppDatabase) {}

  async upsertSecurityPolicy(
    account: SessionAccount,
    organizationId: string,
    input: {
      mfaPolicy?: string;
      sessionTimeoutMinutes?: number;
      ssoRequired?: boolean;
      allowedAuthMethods?: string[];
      ipAllowlist?: string[];
      apiPolicyNotes?: string;
      defaultLocale?: string;
    },
  ) {
    requireOrganizationPermission(account, organizationId, "enterprise.policies.manage");
    const existing = await this.db.query.organizationSecurityPolicies.findFirst({
      where: eq(organizationSecurityPolicies.organizationId, organizationId),
    });
    const values = {
      mfaPolicy: input.mfaPolicy ?? existing?.mfaPolicy ?? "optional",
      mfaRequired: (input.mfaPolicy ?? existing?.mfaPolicy) === "required_all",
      sessionTimeoutMinutes: input.sessionTimeoutMinutes ?? existing?.sessionTimeoutMinutes ?? 480,
      ssoRequired: input.ssoRequired ?? existing?.ssoRequired ?? false,
      allowedAuthMethods: input.allowedAuthMethods ?? existing?.allowedAuthMethods ?? ["password"],
      ipRestrictions: input.ipAllowlist ?? existing?.ipRestrictions ?? [],
      apiPolicy: {
        ...(existing?.apiPolicy ?? {}),
        notes: input.apiPolicyNotes ?? null,
        defaultLocale:
          input.defaultLocale ??
          (existing?.apiPolicy as { defaultLocale?: string } | null)?.defaultLocale ??
          "pt-BR",
      },
      updatedAt: new Date(),
    };
    if (existing) {
      const [row] = await this.db
        .update(organizationSecurityPolicies)
        .set(values)
        .where(eq(organizationSecurityPolicies.id, existing.id))
        .returning();
      return { policy: row };
    }
    const [row] = await this.db
      .insert(organizationSecurityPolicies)
      .values({ organizationId, ...values })
      .returning();
    return { policy: row };
  }

  async getSecurityPolicy(account: SessionAccount, organizationId: string) {
    requireOrganizationPermission(account, organizationId, "enterprise.read");
    const policy = await this.db.query.organizationSecurityPolicies.findFirst({
      where: eq(organizationSecurityPolicies.organizationId, organizationId),
    });
    return { policy: policy ?? null };
  }

  async createSla(
    account: SessionAccount,
    organizationId: string,
    input: {
      name: string;
      availabilityTargetPercent: number;
      responseTimeHours?: number;
      notes?: string;
    },
  ) {
    requireOrganizationPermission(account, organizationId, "enterprise.sla.manage");
    const [row] = await this.db
      .insert(enterpriseSlas)
      .values({
        organizationId,
        name: input.name,
        status: "draft",
        availabilityTarget: String(input.availabilityTargetPercent),
        responseTimeMinutes: input.responseTimeHours ? input.responseTimeHours * 60 : null,
        metadata: { notes: input.notes ?? null },
      })
      .returning();
    return { sla: row };
  }

  async listSlas(account: SessionAccount, organizationId: string) {
    requireOrganizationPermission(account, organizationId, "enterprise.read");
    return {
      items: await this.db.query.enterpriseSlas.findMany({
        where: eq(enterpriseSlas.organizationId, organizationId),
      }),
    };
  }
}
