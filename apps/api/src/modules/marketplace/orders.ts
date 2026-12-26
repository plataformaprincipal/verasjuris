/**
 * Orçamentos e pedidos do marketplace vistos por quem participa: o cliente e o profissional, cada um
 * na sua conta. Substitui, na tela, as rotas antigas que só enxergavam a organização do comprador.
 */
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  isUniqueViolation,
  lawyerProfiles,
  marketplaceDeliveries,
  marketplaceDisputes,
  marketplaceEngagementEvents,
  marketplaceEngagements,
  marketplaceProposals,
  marketplaceRequests,
  marketplaceServiceCategories,
  partnerEarnings,
  paymentIntents,
  professionalServices,
  profiles,
  serviceReviews,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import {
  legalAreaName,
  type OrderActionInput,
  type PayOrderInput,
  type RequestQuoteInput,
  type SendQuoteInput,
} from "@verasjuris/validation";
import { and, count, desc, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { RequestMeta } from "../auth/service.js";
import { notifyUser, openOrderThread } from "../inbox/service.js";
import { attachMedia } from "../media/service.js";
import { syncEarning } from "../partner-money/service.js";
import { commercialSettings } from "../platform-admin/settings.js";
import type { TeamDeps } from "../corporate/team.js";
import { credentials, requireLegalRouting, routeRequest, routingSettings } from "./routing.js";
import { initiateMarketplaceProviderPayment, type MarketplaceModuleDeps } from "./service.js";

type Engagement = typeof marketplaceEngagements.$inferSelect;
type Request = typeof marketplaceRequests.$inferSelect;

const OPEN_DISPUTE = [
  "open",
  "under_review",
  "waiting_client",
  "waiting_provider",
  "mediation",
] as const;
/** Sem resposta do cliente neste prazo, a entrega é considerada aceita (está na política). */
export const AUTO_ACCEPT_DAYS = 7;

const activeOrg = (account: SessionAccount, wanted?: string): string => {
  const active = account.memberships.filter((item) => item.membershipStatus === "active");
  const found = active.find((item) => item.organizationId === wanted) ?? active[0];
  if (!found) throw new AppError("AUTHORIZATION_ERROR", "Sua conta não tem organização ativa.");
  return found.organizationId;
};

async function nameOf(db: AppDatabase, ids: string[]) {
  const rows = ids.length
    ? await db
        .select({ id: profiles.userId, name: profiles.displayName })
        .from(profiles)
        .where(inArray(profiles.userId, [...new Set(ids)]))
    : [];
  return new Map(rows.map((row) => [row.id, row.name]));
}

/* ─── Orçamentos ─── */

export async function requestQuote(
  deps: TeamDeps,
  account: SessionAccount,
  organizationId: string | undefined,
  input: RequestQuoteInput,
  meta: RequestMeta,
) {
  const { db } = deps;
  const { mode } = await routingSettings(db);
  if (mode === "central" && input.serviceId) {
    throw new AppError("CONFLICT", "Conte o que precisa. A plataforma encontra o profissional.");
  }
  const [open] = await db
    .select({ value: count() })
    .from(marketplaceRequests)
    .where(
      and(
        eq(marketplaceRequests.requesterUserId, account.user.id),
        inArray(marketplaceRequests.status, ["open", "receiving_proposals"]),
      ),
    );
  if ((open?.value ?? 0) >= 20) {
    throw new AppError("RATE_LIMIT", "Você já tem 20 pedidos de orçamento abertos.");
  }
  const service = input.serviceId
    ? await db.query.professionalServices.findFirst({
        where: and(
          eq(professionalServices.id, input.serviceId),
          eq(professionalServices.active, true),
          isNull(professionalServices.hiddenReason),
        ),
      })
    : null;
  if (input.serviceId && !service) throw new AppError("NOT_FOUND", "Oferta não disponível.");
  if (service?.professionalProfileId === account.user.id) {
    throw new AppError("CONFLICT", "Este anúncio é seu.");
  }
  const categoryId = service?.categoryId ?? input.categoryId;
  if (!categoryId) {
    throw new AppError("VALIDATION_ERROR", "Escolha a área do pedido.", [
      { path: "categoryId", message: "Obrigatório." },
    ]);
  }
  if (mode === "central") {
    const category = await db.query.marketplaceServiceCategories.findFirst({
      where: and(
        eq(marketplaceServiceCategories.id, categoryId),
        eq(marketplaceServiceCategories.active, true),
      ),
    });
    if (!category) throw new AppError("NOT_FOUND", "Este serviço não está disponível.");
    // Não coletar relato sigiloso que ninguém poderia receber.
    if (category.regulated) {
      await requireLegalRouting(db);
      if (!input.areaKey) {
        throw new AppError("VALIDATION_ERROR", "Escolha a área do direito.", [
          { path: "areaKey", message: "O pedido vai a um advogado dessa área." },
        ]);
      }
    }
  }
  const [row] = await db
    .insert(marketplaceRequests)
    .values({
      organizationId: activeOrg(account, organizationId),
      requesterUserId: account.user.id,
      categoryId,
      areaKey: input.areaKey ?? null,
      title: input.title,
      description: [
        input.description,
        ...input.answers.map((item) => `${item.question}\n${item.answer}`),
      ].join("\n\n"),
      locationCity: input.city ?? null,
      locationState: input.state ?? null,
      budgetMaxCents: input.budgetCents ?? null,
      status: "open",
      serviceId: service?.id ?? null,
      targetProfessionalId: service?.professionalProfileId ?? null,
      routingStatus: mode === "central" ? "searching" : null,
    })
    .returning();
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId: row!.organizationId,
    action: "marketplace.quote_requested",
    resourceType: "marketplace_request",
    resourceId: row!.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  if (mode === "central") await routeRequest(deps, row!.id);
  else if (row!.targetProfessionalId) {
    await notifyUser(db, row!.targetProfessionalId, {
      title: "Novo pedido de orçamento",
      message: input.title,
      resourceType: "marketplace_opportunity",
      resourceId: row!.id,
    });
  } else await alertPros(db, row!);
  return myQuotes(db, account);
}

/** Aviso na hora de pedido aberto, para quem assina o Marketplace Profissional e atua na área. */
async function alertPros(db: AppDatabase, request: Request) {
  const sellers = await db
    .selectDistinct({ userId: professionalServices.professionalProfileId })
    .from(professionalServices)
    .innerJoin(
      lawyerProfiles,
      eq(lawyerProfiles.userId, professionalServices.professionalProfileId),
    )
    .where(
      and(
        eq(professionalServices.categoryId, request.categoryId),
        eq(professionalServices.active, true),
        eq(lawyerProfiles.marketplaceStatus, "active"),
        ne(professionalServices.professionalProfileId, request.requesterUserId),
        sql`exists (select 1 from organization_members m
          join organization_commercial_grants g on g.organization_id = m.organization_id
          where m.user_id = ${professionalServices.professionalProfileId} and m.status = 'active'
            and g.feature_key = 'marketplace.pro' and g.status = 'active' and g.active
            and (g.expires_at is null or g.expires_at > now()))`,
      ),
    )
    .limit(200);
  for (const seller of sellers) {
    await notifyUser(db, seller.userId, {
      title: "Pedido novo na sua área",
      message: request.title,
      resourceType: "marketplace_opportunity",
      resourceId: request.id,
    });
  }
}

/** Número que o cliente informa ao atendimento. */
export const requestProtocol = (row: Pick<Request, "id" | "createdAt">): string =>
  `VJ-${row.createdAt.getUTCFullYear()}-${row.id.slice(0, 8).toUpperCase()}`;

const requestView = (row: Request) => ({
  id: row.id,
  protocol: requestProtocol(row),
  routing: row.routingStatus,
  area: legalAreaName(row.areaKey),
  title: row.title,
  description: row.description,
  city: row.locationCity,
  state: row.locationState,
  budgetCents: row.budgetMaxCents,
  status: row.status,
  direct: row.targetProfessionalId !== null,
  createdAt: row.createdAt.toISOString(),
});

export async function myQuotes(db: AppDatabase, account: SessionAccount) {
  const rows = await db.query.marketplaceRequests.findMany({
    where: and(
      eq(marketplaceRequests.requesterUserId, account.user.id),
      ne(marketplaceRequests.status, "draft"),
      sql`not exists (select 1 from marketplace_checkout_attempt_items i join marketplace_engagements e on e.id = i.engagement_id where e.request_id = ${marketplaceRequests.id})`,
    ),
    orderBy: desc(marketplaceRequests.createdAt),
    limit: 100,
  });
  const proposals = rows.length
    ? await db.query.marketplaceProposals.findMany({
        where: and(
          inArray(
            marketplaceProposals.requestId,
            rows.map((row) => row.id),
          ),
          ne(marketplaceProposals.status, "draft"),
        ),
        orderBy: marketplaceProposals.amountCents,
      })
    : [];
  const people = await credentials(
    db,
    proposals.map((item) => item.professionalProfileId),
  );
  return {
    items: rows.map((row) => ({
      ...requestView(row),
      proposals: proposals
        .filter((item) => item.requestId === row.id)
        .map((item) => ({
          id: item.id,
          professionalUserId: item.professionalProfileId,
          professional: people.get(item.professionalProfileId)?.name ?? "Profissional",
          registration: people.get(item.professionalProfileId)?.registration ?? null,
          amountCents: item.amountCents,
          message: item.message,
          deliverBy: item.estimatedDeliveryAt?.toISOString() ?? null,
          status: item.status,
        })),
    })),
  };
}

export async function cancelQuote(db: AppDatabase, account: SessionAccount, id: string) {
  const [row] = await db
    .update(marketplaceRequests)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(
      and(
        eq(marketplaceRequests.id, id),
        eq(marketplaceRequests.requesterUserId, account.user.id),
        inArray(marketplaceRequests.status, ["open", "receiving_proposals"]),
      ),
    )
    .returning();
  if (!row) throw new AppError("CONFLICT", "Este pedido não pode mais ser cancelado.");
  return myQuotes(db, account);
}

async function requireSeller(db: AppDatabase, account: SessionAccount) {
  const profile = await db.query.lawyerProfiles.findFirst({
    where: eq(lawyerProfiles.userId, account.user.id),
  });
  if (!profile?.marketplaceEnabled || profile.marketplaceStatus !== "active") {
    throw new AppError(
      "AUTHORIZATION_ERROR",
      "Seu perfil de profissional ainda não foi aprovado para o marketplace.",
    );
  }
  return profile;
}

/** Pedidos que o profissional pode responder. A identidade do cliente só aparece após a contratação. */
export async function opportunities(db: AppDatabase, account: SessionAccount) {
  await requireSeller(db, account);
  const me = account.user.id;
  const rows = await db
    .select({
      request: marketplaceRequests,
      category: marketplaceServiceCategories.name,
      proposal: marketplaceProposals,
    })
    .from(marketplaceRequests)
    .innerJoin(
      marketplaceServiceCategories,
      eq(marketplaceServiceCategories.id, marketplaceRequests.categoryId),
    )
    .leftJoin(
      marketplaceProposals,
      and(
        eq(marketplaceProposals.requestId, marketplaceRequests.id),
        eq(marketplaceProposals.professionalProfileId, me),
      ),
    )
    .where(
      and(
        inArray(marketplaceRequests.status, ["open", "receiving_proposals"]),
        ne(marketplaceRequests.requesterUserId, me),
        or(
          eq(marketplaceRequests.targetProfessionalId, me),
          // Modelo antigo: aberto a todos. No centralizado, só o que foi encaminhado e aceito.
          and(
            isNull(marketplaceRequests.targetProfessionalId),
            isNull(marketplaceRequests.routingStatus),
          ),
        ),
      ),
    )
    .orderBy(desc(marketplaceRequests.createdAt))
    .limit(100);
  return {
    items: rows.map((row) => ({
      ...requestView(row.request),
      category: row.category,
      mine: row.proposal
        ? {
            amountCents: row.proposal.amountCents,
            message: row.proposal.message,
            status: row.proposal.status,
          }
        : null,
    })),
  };
}

export async function sendQuote(
  db: AppDatabase,
  account: SessionAccount,
  requestId: string,
  input: SendQuoteInput,
  meta: RequestMeta,
) {
  await requireSeller(db, account);
  const request = await db.query.marketplaceRequests.findFirst({
    where: eq(marketplaceRequests.id, requestId),
  });
  if (
    !request ||
    request.requesterUserId === account.user.id ||
    !["open", "receiving_proposals"].includes(request.status) ||
    (request.targetProfessionalId ?? (request.routingStatus ? null : account.user.id)) !==
      account.user.id
  ) {
    throw new AppError("NOT_FOUND", "Este pedido não está mais aberto.");
  }
  const values = {
    amountCents: input.amountCents,
    message: input.message,
    estimatedDeliveryAt: input.days ? new Date(Date.now() + input.days * 86_400_000) : null,
    status: "submitted" as const,
    updatedAt: new Date(),
  };
  await db
    .insert(marketplaceProposals)
    .values({ requestId, professionalProfileId: account.user.id, ...values })
    .onConflictDoUpdate({
      target: [marketplaceProposals.requestId, marketplaceProposals.professionalProfileId],
      set: { ...values, version: sql`${marketplaceProposals.version} + 1` },
      setWhere: inArray(marketplaceProposals.status, ["draft", "submitted", "viewed", "withdrawn"]),
    });
  await db
    .update(marketplaceRequests)
    .set({ status: "receiving_proposals", updatedAt: new Date() })
    .where(eq(marketplaceRequests.id, requestId));
  await recordAudit(db, {
    actorUserId: account.user.id,
    action: "marketplace.quote_sent",
    resourceType: "marketplace_request",
    resourceId: requestId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { amountCents: input.amountCents },
  });
  await notifyUser(db, request.requesterUserId, {
    title: "Você recebeu um orçamento",
    message: request.title,
    resourceType: "marketplace_request",
    resourceId: requestId,
  });
  return opportunities(db, account);
}

export async function acceptQuote(
  db: AppDatabase,
  account: SessionAccount,
  proposalId: string,
  meta: RequestMeta,
) {
  const now = new Date();
  const engagement = await db
    .transaction(async (tx) => {
      const [row] = await tx
        .select({ proposal: marketplaceProposals, request: marketplaceRequests })
        .from(marketplaceProposals)
        .innerJoin(marketplaceRequests, eq(marketplaceRequests.id, marketplaceProposals.requestId))
        .where(
          and(
            eq(marketplaceProposals.id, proposalId),
            eq(marketplaceRequests.requesterUserId, account.user.id),
          ),
        )
        .for("update");
      if (!row) throw new AppError("NOT_FOUND", "Orçamento não encontrado.");
      if (
        !["submitted", "viewed"].includes(row.proposal.status) ||
        !["open", "receiving_proposals"].includes(row.request.status)
      ) {
        throw new AppError("CONFLICT", "Este orçamento não está mais disponível.");
      }
      await tx
        .update(marketplaceProposals)
        .set({
          status: sql`case when ${marketplaceProposals.id} = ${proposalId} then 'accepted'::marketplace_proposal_status else 'declined'::marketplace_proposal_status end`,
          updatedAt: now,
        })
        .where(
          and(
            eq(marketplaceProposals.requestId, row.request.id),
            inArray(marketplaceProposals.status, ["submitted", "viewed"]),
          ),
        );
      await tx
        .update(marketplaceRequests)
        .set({ status: "in_progress", acceptedProposalId: proposalId, updatedAt: now })
        .where(eq(marketplaceRequests.id, row.request.id));
      const [created] = await tx
        .insert(marketplaceEngagements)
        .values({
          organizationId: row.request.organizationId,
          requestId: row.request.id,
          proposalId,
          professionalProfileId: row.proposal.professionalProfileId,
          status: "pending_payment",
          startedAt: now,
        })
        .returning();
      return created!;
    })
    .catch((error: unknown) => {
      if (isUniqueViolation(error))
        throw new AppError("CONFLICT", "Este pedido já foi contratado.");
      throw error;
    });
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId: engagement.organizationId,
    action: "marketplace.quote_accepted",
    resourceType: "marketplace_engagement",
    resourceId: engagement.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  await notifyUser(db, engagement.professionalProfileId, {
    title: "Seu orçamento foi aceito",
    message: "O pedido começa quando o pagamento for confirmado.",
    resourceType: "marketplace_order",
    resourceId: engagement.id,
  });
  return getOrder(db, account, engagement.id);
}

/* ─── Pedidos ─── */

async function party(db: AppDatabase, account: SessionAccount, id: string) {
  const [row] = await db
    .select({ engagement: marketplaceEngagements, request: marketplaceRequests })
    .from(marketplaceEngagements)
    .innerJoin(marketplaceRequests, eq(marketplaceRequests.id, marketplaceEngagements.requestId))
    .where(eq(marketplaceEngagements.id, id));
  const me = account.user.id;
  if (!row || ![row.request.requesterUserId, row.engagement.professionalProfileId].includes(me)) {
    throw new AppError("NOT_FOUND", "Pedido não encontrado.");
  }
  const role: "partner" | "client" =
    row.engagement.professionalProfileId === me ? "partner" : "client";
  return { ...row, role };
}

const log = (
  db: AppDatabase,
  engagement: Engagement,
  actorUserId: string | null,
  eventType: string,
  toStatus: string,
  reason?: string,
) =>
  db.insert(marketplaceEngagementEvents).values({
    engagementId: engagement.id,
    organizationId: engagement.organizationId,
    actorUserId,
    eventType,
    fromStatus: engagement.status,
    toStatus,
    reason: reason ?? null,
  });

const EVENT: Record<string, string> = {
  delivered: "Entrega enviada",
  accepted: "Entrega aceita",
  auto_accepted: "Entrega aceita por falta de resposta",
  revision: "Ajuste pedido",
  cancelled: "Pedido cancelado",
  disputed: "Disputa aberta",
  dispute_resolved: "Disputa decidida",
  refund_requested: "Devolução pedida",
  refunded: "Valor devolvido",
  paid: "Pagamento confirmado",
};

export async function listOrders(db: AppDatabase, account: SessionAccount) {
  const me = account.user.id;
  const rows = await db
    .select({
      engagement: marketplaceEngagements,
      request: marketplaceRequests,
      amountCents: marketplaceProposals.amountCents,
    })
    .from(marketplaceEngagements)
    .innerJoin(marketplaceRequests, eq(marketplaceRequests.id, marketplaceEngagements.requestId))
    .innerJoin(marketplaceProposals, eq(marketplaceProposals.id, marketplaceEngagements.proposalId))
    .where(
      or(
        eq(marketplaceRequests.requesterUserId, me),
        eq(marketplaceEngagements.professionalProfileId, me),
      ),
    )
    .orderBy(desc(marketplaceEngagements.updatedAt))
    .limit(200);
  const names = await nameOf(
    db,
    rows.flatMap((row) => [row.request.requesterUserId, row.engagement.professionalProfileId]),
  );
  return {
    items: rows.map(({ engagement, request, amountCents }) => {
      const role = engagement.professionalProfileId === me ? "partner" : "client";
      return {
        id: engagement.id,
        title: request.title,
        role,
        with:
          names.get(
            role === "partner" ? request.requesterUserId : engagement.professionalProfileId,
          ) ?? "Conta encerrada",
        status: engagement.status,
        financialStatus: engagement.financialStatus,
        amountCents,
        createdAt: engagement.createdAt.toISOString(),
        updatedAt: engagement.updatedAt.toISOString(),
      };
    }),
  };
}

export async function getOrder(db: AppDatabase, account: SessionAccount, id: string) {
  const { engagement, request, role } = await party(db, account, id);
  const [proposal, deliveries, disputes, events, intent, review, earning, settings, names] =
    await Promise.all([
      db.query.marketplaceProposals.findFirst({
        where: eq(marketplaceProposals.id, engagement.proposalId),
      }),
      db.query.marketplaceDeliveries.findMany({
        where: eq(marketplaceDeliveries.engagementId, id),
        orderBy: desc(marketplaceDeliveries.deliveredAt),
      }),
      db.query.marketplaceDisputes.findMany({
        where: eq(marketplaceDisputes.engagementId, id),
        orderBy: desc(marketplaceDisputes.createdAt),
      }),
      db.query.marketplaceEngagementEvents.findMany({
        where: eq(marketplaceEngagementEvents.engagementId, id),
        orderBy: desc(marketplaceEngagementEvents.createdAt),
        limit: 100,
      }),
      db.query.paymentIntents.findFirst({
        where: and(
          eq(paymentIntents.referenceType, "marketplace_engagement"),
          eq(paymentIntents.referenceId, id),
        ),
        orderBy: desc(paymentIntents.createdAt),
      }),
      db.query.serviceReviews.findFirst({ where: eq(serviceReviews.engagementId, id) }),
      role === "partner"
        ? db.query.partnerEarnings.findFirst({ where: eq(partnerEarnings.engagementId, id) })
        : null,
      commercialSettings(db),
      nameOf(db, [request.requesterUserId, engagement.professionalProfileId]),
    ]);
  const data = (intent?.metadata ?? {}) as Record<string, unknown>;
  const string = (key: string) => (typeof data[key] === "string" ? (data[key] as string) : null);
  const open = disputes.some((item) => (OPEN_DISPUTE as readonly string[]).includes(item.status));
  const { status } = engagement;
  const client = role === "client";
  return {
    id,
    role,
    title: request.title,
    description: request.description,
    status,
    financialStatus: engagement.financialStatus ?? "none",
    amountCents: proposal?.amountCents ?? 0,
    message: proposal?.message ?? null,
    deliverBy: proposal?.estimatedDeliveryAt?.toISOString() ?? null,
    client: names.get(request.requesterUserId) ?? "Conta encerrada",
    partner: names.get(engagement.professionalProfileId) ?? "Conta encerrada",
    partnerUserId: engagement.professionalProfileId,
    createdAt: engagement.createdAt.toISOString(),
    completedAt: engagement.completedAt?.toISOString() ?? null,
    payment:
      client && intent && status === "pending_payment"
        ? {
            id: intent.id,
            status: intent.status,
            method: intent.paymentMethod,
            pixCode: string("pixCopyPaste"),
            pixImage: string("pixQrCodeBase64"),
            invoiceUrl: string("invoiceUrl") ?? string("checkoutUrl"),
          }
        : null,
    paid: !["pending_contract", "pending_payment"].includes(status) && status !== "cancelled",
    deliveries: deliveries.map((item) => ({
      id: item.id,
      description: item.description,
      attachments: item.attachments,
      status: item.status,
      revisionNotes: item.revisionNotes,
      deliveredAt: item.deliveredAt.toISOString(),
    })),
    disputes: disputes.map((item) => ({
      id: item.id,
      description: item.description,
      status: item.status,
      resolution: item.resolution,
      mine: item.openedByUserId === account.user.id,
      createdAt: item.createdAt.toISOString(),
    })),
    events: events
      .filter((item) => EVENT[item.eventType])
      .map((item) => ({
        id: item.id,
        label: EVENT[item.eventType]!,
        reason: item.reason,
        amountCents: item.amountCents,
        createdAt: item.createdAt.toISOString(),
      })),
    review: review ? { rating: review.rating, comment: review.comment } : null,
    earning: earning
      ? {
          grossCents: earning.grossCents,
          feeCents: earning.feeCents,
          commissionCents: earning.commissionCents,
          netCents: earning.netCents,
          status: earning.status,
        }
      : null,
    can: {
      pay: client && status === "pending_payment",
      deliver: !client && ["active", "waiting_provider", "waiting_client"].includes(status),
      accept: client && status === "delivered" && !open,
      revise:
        client &&
        status === "delivered" &&
        !open &&
        engagement.revisionCount < engagement.revisionLimit,
      cancel: ["pending_payment", "active", "waiting_provider", "waiting_client"].includes(status),
      dispute:
        !open &&
        (["active", "waiting_client", "waiting_provider", "delivered"].includes(status) ||
          (status === "completed" &&
            Date.now() - (engagement.completedAt?.getTime() ?? 0) < 30 * 86_400_000)),
      review: client && status === "completed" && !review,
    },
    policy: settings.marketplacePolicy,
  };
}

export async function payOrder(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  input: PayOrderInput,
  deps: MarketplaceModuleDeps,
  meta: RequestMeta,
) {
  const { engagement, role } = await party(db, account, id);
  if (role !== "client") throw new AppError("AUTHORIZATION_ERROR", "Só o cliente paga o pedido.");
  await initiateMarketplaceProviderPayment(
    db,
    account,
    engagement.organizationId!,
    id,
    {
      paymentMethod: input.paymentMethod,
      ...(input.payerDocument ? { payerDocument: input.payerDocument } : {}),
    },
    deps,
    meta,
  );
  return getOrder(db, account, id);
}

export async function orderAction(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  input: OrderActionInput,
  meta: RequestMeta,
) {
  const { engagement, request, role } = await party(db, account, id);
  const { can } = await getOrder(db, account, id);
  const me = account.user.id;
  const other = role === "client" ? engagement.professionalProfileId : request.requesterUserId;
  const allowed = {
    deliver: can.deliver,
    accept: can.accept,
    revise: can.revise,
    cancel: can.cancel,
    dispute: can.dispute,
    review: can.review,
  }[input.action];
  if (!allowed) throw new AppError("CONFLICT", "Esta ação não está disponível agora.");
  const now = new Date();
  const move = async (status: Engagement["status"], extra: Partial<Engagement> = {}) => {
    const [row] = await db
      .update(marketplaceEngagements)
      .set({ status, updatedAt: now, ...extra })
      .where(
        and(
          eq(marketplaceEngagements.id, id),
          eq(marketplaceEngagements.status, engagement.status),
        ),
      )
      .returning();
    if (!row) throw new AppError("CONFLICT", "O pedido mudou agora há pouco. Recarregue a página.");
  };
  let notice = "";
  switch (input.action) {
    case "deliver": {
      // O arquivo entra na conversa do pedido: só cliente e profissional abrem.
      const { thread } = await openOrderThread(db, account, id);
      const attachments = await attachMedia(db, me, input.mediaIds, "thread", thread.id);
      await move("delivered");
      await db.insert(marketplaceDeliveries).values({
        engagementId: id,
        deliveredByUserId: me,
        description: input.description,
        attachments,
      });
      await log(db, engagement, me, "delivered", "delivered");
      notice = "Entrega recebida. Confira e confirme.";
      break;
    }
    case "accept":
      await finish(db, engagement, me, "accepted");
      notice = "O cliente confirmou a entrega.";
      break;
    case "revise":
      await move("waiting_provider", { revisionCount: engagement.revisionCount + 1 });
      await db
        .update(marketplaceDeliveries)
        .set({ status: "revision_requested", revisionNotes: input.reason, updatedAt: now })
        .where(
          and(
            eq(marketplaceDeliveries.engagementId, id),
            eq(marketplaceDeliveries.status, "submitted"),
          ),
        );
      await log(db, engagement, me, "revision", "waiting_provider", input.reason);
      notice = "O cliente pediu um ajuste.";
      break;
    case "cancel":
      if (engagement.status === "pending_payment") {
        await move("cancelled", { cancelledAt: now, cancellationReason: input.reason });
        await log(db, engagement, me, "cancelled", "cancelled", input.reason);
      } else {
        // Já pago: cancela e abre o pedido de devolução para a administração decidir.
        await move("cancelled", {
          cancelledAt: now,
          cancellationReason: input.reason,
          financialStatus: "refund_requested",
        });
        await log(db, engagement, me, "cancelled", "cancelled", input.reason);
        await log(db, engagement, me, "refund_requested", "cancelled");
      }
      await db
        .update(marketplaceRequests)
        .set({ status: "cancelled", updatedAt: now })
        .where(eq(marketplaceRequests.id, request.id));
      await syncEarning(db, id);
      notice = "O pedido foi cancelado.";
      break;
    case "dispute":
      await move("disputed");
      await db.insert(marketplaceDisputes).values({
        engagementId: id,
        openedByUserId: me,
        reasonCode: role,
        description: input.reason,
      });
      await log(db, engagement, me, "disputed", "disputed", input.reason);
      await syncEarning(db, id);
      notice = "Foi aberta uma disputa. A administração vai analisar.";
      break;
    case "review":
      await db.insert(serviceReviews).values({
        engagementId: id,
        reviewerUserId: me,
        professionalProfileId: engagement.professionalProfileId,
        rating: input.rating,
        comment: input.comment || null,
        status: "published",
      });
      notice = "Você recebeu uma avaliação.";
      break;
  }
  await recordAudit(db, {
    actorUserId: me,
    organizationId: engagement.organizationId,
    action: `marketplace.order_${input.action}`,
    resourceType: "marketplace_engagement",
    resourceId: id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
  });
  await notifyUser(db, other, {
    title: request.title,
    message: notice,
    resourceType: "marketplace_order",
    resourceId: id,
  });
  return getOrder(db, account, id);
}

async function finish(
  db: AppDatabase,
  engagement: Engagement,
  actorUserId: string | null,
  event: "accepted" | "auto_accepted",
) {
  const now = new Date();
  const [row] = await db
    .update(marketplaceEngagements)
    .set({ status: "completed", completedAt: now, updatedAt: now })
    .where(
      and(
        eq(marketplaceEngagements.id, engagement.id),
        eq(marketplaceEngagements.status, "delivered"),
      ),
    )
    .returning();
  if (!row) throw new AppError("CONFLICT", "O pedido mudou agora há pouco. Recarregue a página.");
  await db
    .update(marketplaceDeliveries)
    .set({ status: "accepted", acceptedAt: now, updatedAt: now })
    .where(
      and(
        eq(marketplaceDeliveries.engagementId, engagement.id),
        eq(marketplaceDeliveries.status, "submitted"),
      ),
    );
  await db
    .update(marketplaceRequests)
    .set({ status: "completed", updatedAt: now })
    .where(eq(marketplaceRequests.id, engagement.requestId));
  await log(db, engagement, actorUserId, event, "completed");
  await syncEarning(db, engagement.id);
}

/** Rotina: conclui entregas sem resposta no prazo da política. Disputa aberta segura tudo. */
export async function autoAcceptDeliveries(db: AppDatabase): Promise<number> {
  const rows = await db.query.marketplaceEngagements.findMany({
    where: and(
      eq(marketplaceEngagements.status, "delivered"),
      lt(marketplaceEngagements.updatedAt, new Date(Date.now() - AUTO_ACCEPT_DAYS * 86_400_000)),
    ),
    limit: 100,
  });
  for (const row of rows) {
    await finish(db, row, null, "auto_accepted").catch(() => undefined);
    await notifyUser(db, row.professionalProfileId, {
      title: "Entrega aceita",
      message: "O cliente não respondeu no prazo e a entrega foi considerada aceita.",
      resourceType: "marketplace_order",
      resourceId: row.id,
    });
  }
  return rows.length;
}
