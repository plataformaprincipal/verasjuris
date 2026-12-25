import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  lawyerProfiles,
  marketplaceDisputes,
  marketplaceEngagementEvents,
  marketplaceEngagements,
  marketplaceProposals,
  marketplaceRequests,
  marketplaceServiceCategories,
  professionalServices,
  profiles,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import type { AdminCategoryInput, ResolveDisputeInput } from "@verasjuris/validation";
import { asc, desc, eq, inArray } from "drizzle-orm";
import type { RequestMeta } from "../auth/service.js";
import { notifyUser } from "../inbox/service.js";
import { refundEngagement, syncEarning } from "../partner-money/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import type { StoreDeps } from "../store/service.js";
import { ensureMarketplaceCategories } from "./service.js";

const guard = (account: SessionAccount) =>
  requirePlatformPermission(account, "platform.marketplace.moderate");

async function audit(
  db: AppDatabase,
  account: SessionAccount,
  action: string,
  resourceId: string,
  meta: RequestMeta,
  after: Record<string, unknown>,
) {
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: `platform.marketplace_${action}`,
    resourceType: "marketplace",
    resourceId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after,
  });
}

/** Tudo que a administração precisa, sem o texto do pedido nem a conversa: há sigilo profissional. */
export async function adminMarketplace(db: AppDatabase, account: SessionAccount) {
  guard(account);
  await ensureMarketplaceCategories(db);
  const [orders, disputes, services, categories, sellers] = await Promise.all([
    db
      .select({
        engagement: marketplaceEngagements,
        amountCents: marketplaceProposals.amountCents,
        clientId: marketplaceRequests.requesterUserId,
      })
      .from(marketplaceEngagements)
      .innerJoin(
        marketplaceProposals,
        eq(marketplaceProposals.id, marketplaceEngagements.proposalId),
      )
      .innerJoin(marketplaceRequests, eq(marketplaceRequests.id, marketplaceEngagements.requestId))
      .orderBy(desc(marketplaceEngagements.updatedAt))
      .limit(300),
    db.query.marketplaceDisputes.findMany({
      orderBy: desc(marketplaceDisputes.createdAt),
      limit: 100,
    }),
    db
      .select({ service: professionalServices, category: marketplaceServiceCategories.name })
      .from(professionalServices)
      .innerJoin(
        marketplaceServiceCategories,
        eq(marketplaceServiceCategories.id, professionalServices.categoryId),
      )
      .orderBy(desc(professionalServices.createdAt))
      .limit(300),
    db.query.marketplaceServiceCategories.findMany({
      orderBy: [
        asc(marketplaceServiceCategories.sortOrder),
        asc(marketplaceServiceCategories.name),
      ],
    }),
    db.query.lawyerProfiles.findMany({
      where: eq(lawyerProfiles.marketplaceEnabled, true),
      columns: { userId: true, marketplaceStatus: true },
    }),
  ]);
  const ids = [
    ...orders.flatMap((row) => [row.clientId, row.engagement.professionalProfileId]),
    ...services.map((row) => row.service.professionalProfileId),
  ];
  const people = ids.length
    ? await db
        .select({ id: profiles.userId, name: profiles.displayName })
        .from(profiles)
        .where(inArray(profiles.userId, [...new Set(ids)]))
    : [];
  const name = (id: string) => people.find((row) => row.id === id)?.name ?? "Conta encerrada";
  return {
    sellers: {
      active: sellers.filter((row) => row.marketplaceStatus === "active").length,
      pending: sellers.filter((row) => row.marketplaceStatus === "pending").length,
    },
    orders: orders.map(({ engagement, amountCents, clientId }) => ({
      id: engagement.id,
      client: name(clientId),
      partner: name(engagement.professionalProfileId),
      amountCents,
      status: engagement.status,
      financialStatus: engagement.financialStatus ?? "none",
      reason: engagement.cancellationReason,
      createdAt: engagement.createdAt.toISOString(),
    })),
    disputes: disputes
      .filter((row) => row.engagementId)
      .map((row) => ({
        id: row.id,
        engagementId: row.engagementId!,
        openedBy: row.reasonCode === "partner" ? "Profissional" : "Cliente",
        description: row.description,
        status: row.status,
        resolution: row.resolution,
        createdAt: row.createdAt.toISOString(),
      })),
    services: services.map(({ service, category }) => ({
      id: service.id,
      title: service.title,
      description: service.description,
      kind: service.kind,
      category,
      partner: name(service.professionalProfileId),
      active: service.active,
      hiddenReason: service.hiddenReason,
      createdAt: service.createdAt.toISOString(),
    })),
    categories: categories.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      parentId: row.parentId,
      regulated: row.regulated,
      questions: row.questions,
      active: row.active,
    })),
  };
}

export async function hideService(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  reason: string | null,
  meta: RequestMeta,
) {
  guard(account);
  const [row] = await db
    .update(professionalServices)
    .set({ hiddenReason: reason, updatedAt: new Date() })
    .where(eq(professionalServices.id, id))
    .returning();
  if (!row) throw new AppError("NOT_FOUND", "Anúncio não encontrado.");
  await audit(db, account, reason ? "service_hidden" : "service_restored", id, meta, { reason });
  await notifyUser(db, row.professionalProfileId, {
    title: reason ? "Anúncio retirado do ar" : "Anúncio de volta ao ar",
    message: reason ? `${row.title}: ${reason}` : row.title,
    resourceType: "professional_service",
    resourceId: id,
  });
  return adminMarketplace(db, account);
}

const slug = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 60);

export async function saveCategory(
  db: AppDatabase,
  account: SessionAccount,
  id: string | null,
  input: AdminCategoryInput,
  meta: RequestMeta,
) {
  guard(account);
  if (input.parentId) {
    const parent = await db.query.marketplaceServiceCategories.findFirst({
      where: eq(marketplaceServiceCategories.id, input.parentId),
    });
    if (!parent || parent.parentId || parent.id === id) {
      throw new AppError("VALIDATION_ERROR", "Escolha uma categoria principal.");
    }
  }
  const values = {
    name: input.name,
    description: input.description || null,
    parentId: input.parentId ?? null,
    regulated: input.regulated,
    ...(input.questions ? { questions: input.questions } : {}),
    active: input.active,
    updatedAt: new Date(),
  };
  if (id) {
    await db
      .update(marketplaceServiceCategories)
      .set(values)
      .where(eq(marketplaceServiceCategories.id, id));
  } else {
    const [row] = await db
      .insert(marketplaceServiceCategories)
      .values({ key: slug(input.name), sortOrder: 100, ...values })
      .onConflictDoNothing()
      .returning();
    if (!row) throw new AppError("CONFLICT", "Já existe uma categoria com este nome.");
  }
  await audit(db, account, "category_saved", id ?? input.name, meta, values);
  return adminMarketplace(db, account);
}

export async function decideDispute(
  deps: StoreDeps,
  account: SessionAccount,
  id: string,
  input: ResolveDisputeInput,
  meta: RequestMeta,
) {
  guard(account);
  const { db } = deps;
  const dispute = await db.query.marketplaceDisputes.findFirst({
    where: eq(marketplaceDisputes.id, id),
  });
  if (!dispute?.engagementId || ["resolved", "closed", "cancelled"].includes(dispute.status)) {
    throw new AppError("CONFLICT", "Esta disputa já foi decidida.");
  }
  if (input.outcome === "split" && !input.refundCents) {
    throw new AppError("VALIDATION_ERROR", "Informe o valor a devolver.", [
      { path: "refundCents", message: "Obrigatório nesta decisão." },
    ]);
  }
  // A devolução vem antes: se o Asaas recusar, a disputa continua aberta.
  if (input.outcome !== "partner") {
    await refundEngagement(
      deps,
      account,
      dispute.engagementId,
      {
        reason: input.resolution,
        ...(input.outcome === "split" ? { amountCents: input.refundCents! } : {}),
      },
      meta,
    );
  }
  const now = new Date();
  await db
    .update(marketplaceDisputes)
    .set({ status: "resolved", resolution: input.resolution, resolvedAt: now, updatedAt: now })
    .where(eq(marketplaceDisputes.id, id));
  const status = input.outcome === "client" ? "cancelled" : "completed";
  const [engagement] = await db
    .update(marketplaceEngagements)
    .set({
      status,
      updatedAt: now,
      ...(status === "completed" ? { completedAt: now } : { cancelledAt: now }),
    })
    .where(eq(marketplaceEngagements.id, dispute.engagementId))
    .returning();
  await db.insert(marketplaceEngagementEvents).values({
    engagementId: dispute.engagementId,
    organizationId: engagement!.organizationId,
    actorUserId: account.user.id,
    eventType: "dispute_resolved",
    fromStatus: "disputed",
    toStatus: status,
    reason: input.resolution,
  });
  await syncEarning(db, dispute.engagementId);
  await audit(db, account, "dispute_resolved", id, meta, {
    outcome: input.outcome,
    refundCents: input.refundCents ?? null,
  });
  const request = await db.query.marketplaceRequests.findFirst({
    where: eq(marketplaceRequests.id, engagement!.requestId),
  });
  for (const userId of [request!.requesterUserId, engagement!.professionalProfileId]) {
    await notifyUser(db, userId, {
      title: "Disputa decidida",
      message: "Abra o pedido para ver a decisão.",
      resourceType: "marketplace_order",
      resourceId: dispute.engagementId,
    });
  }
  return adminMarketplace(db, account);
}
