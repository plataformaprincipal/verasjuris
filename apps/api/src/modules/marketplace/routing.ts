/**
 * Encaminhamento interno: a solicitação vai a um parceiro habilitado por vez, com prazo.
 * Recusou ou não respondeu, passa ao próximo. Ninguém paga para receber antes.
 */
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  isUniqueViolation,
  lawyerProfiles,
  marketplaceEngagements,
  marketplacePartners,
  marketplaceProposals,
  marketplaceRequests,
  marketplaceRoutings,
  marketplaceServiceCategories,
  partnerAccounts,
  profiles,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import {
  legalAreaName,
  marketplaceRoutingSettingsSchema,
  type marketplacePartnerReviewSchema,
  type marketplacePartnerSchema,
  type MarketplaceRoutingSettings,
} from "@verasjuris/validation";
import { and, asc, count, desc, eq, inArray, isNotNull, lt, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import type { RequestMeta } from "../auth/service.js";
import { alertTeam, type TeamDeps } from "../corporate/team.js";
import { notifyUser } from "../inbox/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { readSetting, writeSetting } from "../platform-admin/settings.js";

const KEY = "marketplace_routing";
const HOUR = 3_600_000;
type Request = typeof marketplaceRequests.$inferSelect;
type Partner = typeof marketplacePartners.$inferSelect;

export async function routingSettings(db: AppDatabase): Promise<MarketplaceRoutingSettings> {
  const parsed = marketplaceRoutingSettingsSchema.safeParse(
    (await readSetting(db, KEY))?.value ?? {},
  );
  return parsed.success ? parsed.data : marketplaceRoutingSettingsSchema.parse({});
}

/** Trava única para todo caminho em que o sistema leva um cliente a um advogado. */
export async function requireLegalRouting(db: AppDatabase): Promise<void> {
  if ((await routingSettings(db)).legal) return;
  throw new AppError(
    "CONFLICT",
    "O encaminhamento a advogados ainda não está disponível. Você pode seguir com o guia e com a IA.",
  );
}

const note = (
  db: AppDatabase,
  account: SessionAccount | null,
  action: string,
  resourceId: string,
  meta: RequestMeta | null,
  after: Record<string, unknown> = {},
) =>
  recordAudit(db, {
    actorUserId: account?.user.id ?? null,
    organizationId: null,
    action: `marketplace.${action}`,
    resourceType: "marketplace_routing",
    resourceId,
    source: account ? "api" : "system",
    requestId: meta?.requestId,
    ip: meta?.ip,
    after,
  });

/* —— Distribuição —— */

async function openLoad(db: AppDatabase, userIds: string[]): Promise<Map<string, number>> {
  if (userIds.length === 0) return new Map();
  const waiting = await db
    .select({ id: marketplaceRoutings.partnerUserId, n: count() })
    .from(marketplaceRoutings)
    .innerJoin(marketplaceRequests, eq(marketplaceRequests.id, marketplaceRoutings.requestId))
    .where(
      and(
        inArray(marketplaceRoutings.partnerUserId, userIds),
        inArray(marketplaceRoutings.status, ["offered", "accepted"]),
        inArray(marketplaceRequests.status, ["open", "receiving_proposals"]),
      ),
    )
    .groupBy(marketplaceRoutings.partnerUserId);
  const working = await db
    .select({ id: marketplaceEngagements.professionalProfileId, n: count() })
    .from(marketplaceEngagements)
    .where(
      and(
        inArray(marketplaceEngagements.professionalProfileId, userIds),
        inArray(marketplaceEngagements.status, ["active", "waiting_provider", "delivered"]),
      ),
    )
    .groupBy(marketplaceEngagements.professionalProfileId);
  const load = new Map<string, number>();
  for (const row of [...waiting, ...working]) load.set(row.id, (load.get(row.id) ?? 0) + row.n);
  return load;
}

/** Quem pode atender, do menos ao mais ocupado; empate, quem recebeu há mais tempo. */
async function candidates(db: AppDatabase, request: Request, regulated: boolean) {
  const [partners, history] = await Promise.all([
    db.query.marketplacePartners.findMany({
      where: and(
        eq(marketplacePartners.status, "approved"),
        ne(marketplacePartners.userId, request.requesterUserId),
      ),
    }),
    db
      .select({
        id: marketplaceRoutings.partnerUserId,
        requestId: marketplaceRoutings.requestId,
        last: sql<string>`max(${marketplaceRoutings.createdAt})::text`,
      })
      .from(marketplaceRoutings)
      .groupBy(marketplaceRoutings.partnerUserId, marketplaceRoutings.requestId),
  ]);
  const tried = new Set(history.filter((row) => row.requestId === request.id).map((row) => row.id));
  const last = new Map<string, string>();
  for (const row of history) {
    if (row.last > (last.get(row.id) ?? "")) last.set(row.id, row.last);
  }
  const fits = (partner: Partner) =>
    partner.available &&
    !tried.has(partner.userId) &&
    partner.categoryIds.includes(request.categoryId) &&
    // Caso criminal só vai a quem atua no criminal.
    (!regulated ||
      (partner.kind === "legal" &&
        request.areaKey !== null &&
        partner.areaKeys.includes(request.areaKey))) &&
    (partner.remote || !request.locationState || partner.states.includes(request.locationState));
  const able = partners.filter(fits);
  const load = await openLoad(
    db,
    able.map((partner) => partner.userId),
  );
  return able
    .filter((partner) => (load.get(partner.userId) ?? 0) < partner.capacity)
    .sort(
      (a, b) =>
        (load.get(a.userId) ?? 0) - (load.get(b.userId) ?? 0) ||
        (last.get(a.userId) ?? "").localeCompare(last.get(b.userId) ?? ""),
    );
}

async function setStatus(db: AppDatabase, id: string, routingStatus: string) {
  await db
    .update(marketplaceRequests)
    .set({ routingStatus, targetProfessionalId: null, updatedAt: new Date() })
    .where(eq(marketplaceRequests.id, id));
}

async function offerTo(
  deps: TeamDeps,
  request: Request,
  partnerUserId: string,
  hours: number,
  assignedByUserId: string | null,
): Promise<boolean> {
  try {
    await deps.db.insert(marketplaceRoutings).values({
      requestId: request.id,
      partnerUserId,
      assignedByUserId,
      expiresAt: new Date(Date.now() + hours * HOUR),
    });
  } catch (error) {
    // Outra rotina já encaminhou a mesma solicitação.
    if (isUniqueViolation(error)) return false;
    throw error;
  }
  await setStatus(deps.db, request.id, "offered");
  await notifyUser(deps.db, partnerUserId, {
    title: "Nova solicitação para você",
    message: `${request.title}. Responda em até ${hours} ${hours === 1 ? "hora" : "horas"}.`,
    resourceType: "marketplace_opportunity",
    resourceId: request.id,
  });
  return true;
}

/** Leva a solicitação ao próximo parceiro, ou diz ao cliente e à equipe que não há ninguém. */
export async function routeRequest(deps: TeamDeps, requestId: string): Promise<string> {
  const { db } = deps;
  const [row] = await db
    .select({ request: marketplaceRequests, regulated: marketplaceServiceCategories.regulated })
    .from(marketplaceRequests)
    .innerJoin(
      marketplaceServiceCategories,
      eq(marketplaceServiceCategories.id, marketplaceRequests.categoryId),
    )
    .where(eq(marketplaceRequests.id, requestId));
  if (!row || !["open", "receiving_proposals"].includes(row.request.status)) return "closed";
  const { request, regulated } = row;
  const settings = await routingSettings(db);
  const before = request.routingStatus;
  const tell = async (status: string, client: string, team: string) => {
    await setStatus(db, request.id, status);
    if (before === status) return;
    await notifyUser(db, request.requesterUserId, {
      title: "Sobre a sua solicitação",
      message: client,
      resourceType: "marketplace_request",
      resourceId: request.id,
    });
    await alertTeam(deps, {
      title: team,
      message: request.title,
      path: "/admin/marketplace",
      key: `routing:${request.id}:${status}`,
      email: true,
    });
  };
  if (regulated && !settings.legal) {
    await tell(
      "legal_hold",
      "O encaminhamento a advogados ainda não está disponível. Nada foi cobrado. Avisamos quando abrir.",
      "Solicitação de advocacia esperando a liberação jurídica",
    );
    return "legal_hold";
  }
  if (settings.auto) {
    for (const partner of await candidates(db, request, regulated)) {
      if (await offerTo(deps, request, partner.userId, settings.responseHours, null))
        return "offered";
      return "offered";
    }
  }
  await tell(
    "no_partner",
    "Ainda não há profissional disponível para esta solicitação. Nada foi cobrado. Nossa equipe já foi avisada.",
    "Solicitação sem parceiro disponível",
  );
  return "no_partner";
}

/** Rotina: prazo vencido passa adiante; aceite sem proposta volta para a fila; sem parceiro, tenta de novo. */
export async function advanceRoutings(deps: TeamDeps) {
  const { db } = deps;
  const now = new Date();
  const settings = await routingSettings(db);
  const expired = await db
    .update(marketplaceRoutings)
    .set({ status: "expired", respondedAt: now, updatedAt: now })
    .where(and(eq(marketplaceRoutings.status, "offered"), lt(marketplaceRoutings.expiresAt, now)))
    .returning();
  const idle = await db
    .update(marketplaceRoutings)
    .set({ status: "released", reason: "Aceitou e não enviou proposta", updatedAt: now })
    .where(
      and(
        eq(marketplaceRoutings.status, "accepted"),
        lt(
          marketplaceRoutings.respondedAt,
          new Date(now.getTime() - 2 * settings.responseHours * HOUR),
        ),
        sql`exists (select 1 from ${marketplaceRequests} r where r.id = ${marketplaceRoutings.requestId} and r.status = 'open')`,
        sql`not exists (select 1 from ${marketplaceProposals} p where p.request_id = ${marketplaceRoutings.requestId} and p.professional_profile_id = ${marketplaceRoutings.partnerUserId})`,
      ),
    )
    .returning();
  const waiting = await db
    .select({ id: marketplaceRequests.id })
    .from(marketplaceRequests)
    .where(
      and(
        inArray(marketplaceRequests.status, ["open", "receiving_proposals"]),
        inArray(marketplaceRequests.routingStatus, ["no_partner", "searching", "legal_hold"]),
      ),
    )
    .orderBy(asc(marketplaceRequests.createdAt))
    .limit(200);
  const ids = new Set([
    ...expired.map((row) => row.requestId),
    ...idle.map((row) => row.requestId),
    ...waiting.map((row) => row.id),
  ]);
  let moved = 0;
  for (const id of ids) if ((await routeRequest(deps, id)) === "offered") moved += 1;
  return { expired: expired.length, released: idle.length, moved, waiting: ids.size - moved };
}

/* —— Parceiro —— */

const partnerView = (row: Partner) => ({
  kind: row.kind,
  name: row.name,
  profession: row.profession,
  registration: row.registration,
  presentation: row.presentation,
  categoryIds: row.categoryIds,
  areaKeys: row.areaKeys,
  states: row.states,
  remote: row.remote,
  available: row.available,
  capacity: row.capacity,
  status: row.status,
  reviewNotes: row.reviewNotes,
});

export async function partnerDesk(db: AppDatabase, account: SessionAccount) {
  const me = account.user.id;
  const [partner, lawyer, settings] = await Promise.all([
    db.query.marketplacePartners.findFirst({ where: eq(marketplacePartners.userId, me) }),
    db.query.partnerAccounts.findFirst({ where: eq(partnerAccounts.userId, me) }),
    routingSettings(db),
  ]);
  const offers = await db
    .select({
      routing: marketplaceRoutings,
      request: marketplaceRequests,
      category: marketplaceServiceCategories.name,
    })
    .from(marketplaceRoutings)
    .innerJoin(marketplaceRequests, eq(marketplaceRequests.id, marketplaceRoutings.requestId))
    .innerJoin(
      marketplaceServiceCategories,
      eq(marketplaceServiceCategories.id, marketplaceRequests.categoryId),
    )
    .where(
      and(eq(marketplaceRoutings.partnerUserId, me), eq(marketplaceRoutings.status, "offered")),
    )
    .orderBy(asc(marketplaceRoutings.expiresAt));
  const [record] = await db
    .select({
      received: sql<number>`count(*)::int`,
      accepted: sql<number>`count(*) filter (where ${marketplaceRoutings.status} in ('accepted', 'released'))::int`,
      late: sql<number>`count(*) filter (where ${marketplaceRoutings.status} = 'expired')::int`,
    })
    .from(marketplaceRoutings)
    .where(eq(marketplaceRoutings.partnerUserId, me));
  return {
    partner: partner ? partnerView(partner) : null,
    lawyerApproved: lawyer?.status === "approved",
    legalOpen: settings.legal,
    offers: offers.map(({ routing, request, category }) => ({
      id: routing.id,
      title: request.title,
      category,
      area: legalAreaName(request.areaKey),
      // Antes do aceite, só o que o cliente descreveu. Nome e contato, depois.
      description: request.description,
      city: request.locationCity,
      state: request.locationState,
      expiresAt: routing.expiresAt.toISOString(),
    })),
    record: record ?? { received: 0, accepted: 0, late: 0 },
  };
}

export async function savePartner(
  deps: TeamDeps,
  account: SessionAccount,
  input: z.infer<typeof marketplacePartnerSchema>,
  meta: RequestMeta,
) {
  const { db } = deps;
  const me = account.user.id;
  const [old, lawyer, categories] = await Promise.all([
    db.query.marketplacePartners.findFirst({ where: eq(marketplacePartners.userId, me) }),
    db.query.partnerAccounts.findFirst({ where: eq(partnerAccounts.userId, me) }),
    db.query.marketplaceServiceCategories.findMany({
      where: inArray(marketplaceServiceCategories.id, input.categoryIds),
    }),
  ]);
  if (old?.status === "suspended") {
    throw new AppError(
      "AUTHORIZATION_ERROR",
      "Seu cadastro está suspenso. Fale com o atendimento.",
    );
  }
  if (categories.length !== new Set(input.categoryIds).size) {
    throw new AppError("VALIDATION_ERROR", "Há um serviço que não existe mais.");
  }
  if (input.kind === "legal" && lawyer?.status !== "approved") {
    throw new AppError(
      "CONFLICT",
      "Primeiro faça o cadastro de advogado, para conferirmos a sua OAB.",
    );
  }
  if (input.kind === "service" && categories.some((item) => item.regulated)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Serviço de advocacia é só para advogado com OAB conferida.",
    );
  }
  const registration =
    input.kind === "legal" ? `OAB/${lawyer!.oabState} ${lawyer!.oabNumber}` : input.registration;
  // Mudar quem é ou o que faz pede nova conferência; disponibilidade e regiões, não.
  const same =
    old &&
    old.kind === input.kind &&
    old.name === input.name &&
    old.profession === input.profession &&
    (old.registration ?? "") === registration &&
    input.categoryIds.every((id) => old.categoryIds.includes(id));
  const status =
    input.kind === "legal" && old?.status !== "rejected"
      ? "approved"
      : same
        ? old.status
        : "pending";
  const values = { ...input, registration: registration || null, status, updatedAt: new Date() };
  await db
    .insert(marketplacePartners)
    .values({ userId: me, ...values })
    .onConflictDoUpdate({ target: marketplacePartners.userId, set: values });
  if (status === "approved") await syncProfile(db, me, input.kind, input.name);
  await note(db, account, "partner_saved", me, meta, { kind: input.kind, status });
  if (status === "pending" && old?.status !== "pending") {
    await alertTeam(deps, {
      title: "Parceiro novo para conferir",
      message: `${input.name}, ${input.profession}`,
      path: "/admin/marketplace",
      key: `partner:${me}:${Date.now()}`,
    });
  }
  return partnerDesk(db, account);
}

/** Propostas e pedidos se ligam a este registro interno. Continua privado e fora de vitrine. */
async function syncProfile(
  db: AppDatabase,
  userId: string,
  kind: Partner["kind"],
  professionalName: string,
) {
  const values = {
    professionalName,
    marketplaceEnabled: true,
    marketplaceStatus: "active",
    updatedAt: new Date(),
  };
  await db
    .insert(lawyerProfiles)
    .values({ userId, ...values, visibility: "private" })
    .onConflictDoUpdate({ target: lawyerProfiles.userId, set: values });
  if (kind === "legal") {
    await db
      .update(lawyerProfiles)
      .set({ oabVerificationStatus: "verified" })
      .where(eq(lawyerProfiles.userId, userId));
  }
}

async function myOffer(db: AppDatabase, account: SessionAccount, id: string) {
  const row = await db.query.marketplaceRoutings.findFirst({
    where: and(
      eq(marketplaceRoutings.id, id),
      eq(marketplaceRoutings.partnerUserId, account.user.id),
    ),
  });
  if (!row || row.status !== "offered" || row.expiresAt < new Date()) {
    throw new AppError("CONFLICT", "Esta solicitação não está mais com você.");
  }
  return row;
}

export async function acceptRouting(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  meta: RequestMeta,
) {
  const row = await myOffer(db, account, id);
  await db.transaction(async (tx) => {
    const [won] = await tx
      .update(marketplaceRoutings)
      .set({ status: "accepted", respondedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(marketplaceRoutings.id, id), eq(marketplaceRoutings.status, "offered")))
      .returning();
    const [request] = await tx
      .update(marketplaceRequests)
      .set({
        routingStatus: "accepted",
        targetProfessionalId: account.user.id,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(marketplaceRequests.id, row.requestId),
          inArray(marketplaceRequests.status, ["open", "receiving_proposals"]),
        ),
      )
      .returning();
    if (!won || !request) {
      throw new AppError("CONFLICT", "O cliente encerrou esta solicitação.");
    }
    await notifyUser(tx as unknown as AppDatabase, request.requesterUserId, {
      title: "Sua solicitação foi aceita",
      message: "O profissional está preparando a proposta. Você aprova antes de pagar.",
      resourceType: "marketplace_request",
      resourceId: request.id,
    });
  });
  await note(db, account, "routing_accepted", id, meta);
  return partnerDesk(db, account);
}

export async function declineRouting(
  deps: TeamDeps,
  account: SessionAccount,
  id: string,
  reason: string,
  meta: RequestMeta,
) {
  const row = await myOffer(deps.db, account, id);
  await deps.db
    .update(marketplaceRoutings)
    .set({
      status: "declined",
      reason: reason || null,
      respondedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(marketplaceRoutings.id, id), eq(marketplaceRoutings.status, "offered")));
  await note(deps.db, account, "routing_declined", id, meta, { reason });
  await routeRequest(deps, row.requestId);
  return partnerDesk(deps.db, account);
}

/* —— Admin —— */

export async function routingDesk(db: AppDatabase, account: SessionAccount) {
  requirePlatformPermission(account, "platform.marketplace.moderate");
  const [settings, partners, requests] = await Promise.all([
    routingSettings(db),
    db.query.marketplacePartners.findMany({
      orderBy: desc(marketplacePartners.updatedAt),
      limit: 500,
    }),
    db
      .select({ request: marketplaceRequests, category: marketplaceServiceCategories.name })
      .from(marketplaceRequests)
      .innerJoin(
        marketplaceServiceCategories,
        eq(marketplaceServiceCategories.id, marketplaceRequests.categoryId),
      )
      .where(isNotNull(marketplaceRequests.routingStatus))
      .orderBy(desc(marketplaceRequests.createdAt))
      .limit(200),
  ]);
  const history = requests.length
    ? await db
        .select({ routing: marketplaceRoutings, name: marketplacePartners.name })
        .from(marketplaceRoutings)
        .leftJoin(
          marketplacePartners,
          eq(marketplacePartners.userId, marketplaceRoutings.partnerUserId),
        )
        .where(
          inArray(
            marketplaceRoutings.requestId,
            requests.map(({ request }) => request.id),
          ),
        )
        .orderBy(asc(marketplaceRoutings.createdAt))
    : [];
  const load = await openLoad(
    db,
    partners.map((row) => row.userId),
  );
  return {
    settings,
    partners: partners.map((row) => ({
      userId: row.userId,
      ...partnerView(row),
      open: load.get(row.userId) ?? 0,
      received: history.filter((item) => item.routing.partnerUserId === row.userId).length,
      late: history.filter(
        (item) => item.routing.partnerUserId === row.userId && item.routing.status === "expired",
      ).length,
    })),
    // O texto do cliente fica fora, por sigilo: a equipe vê título, área e andamento.
    requests: requests.map(({ request, category }) => ({
      id: request.id,
      title: request.title,
      category,
      categoryId: request.categoryId,
      areaKey: request.areaKey,
      area: legalAreaName(request.areaKey),
      state: request.locationState,
      status: request.status,
      routingStatus: request.routingStatus!,
      createdAt: request.createdAt.toISOString(),
      history: history
        .filter((item) => item.routing.requestId === request.id)
        .map(({ routing, name }) => ({
          partner: name ?? "Parceiro removido",
          status: routing.status,
          manual: routing.assignedByUserId !== null,
          reason: routing.reason,
          at: routing.createdAt.toISOString(),
          expiresAt: routing.expiresAt.toISOString(),
        })),
    })),
  };
}

export async function saveRoutingSettings(
  db: AppDatabase,
  account: SessionAccount,
  input: MarketplaceRoutingSettings,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.payments.approve");
  await writeSetting(db, KEY, input, account.user.id);
  await note(db, account, "routing_settings_saved", KEY, meta, input);
  return routingDesk(db, account);
}

export async function reviewMarketplacePartner(
  deps: TeamDeps,
  account: SessionAccount,
  userId: string,
  input: z.infer<typeof marketplacePartnerReviewSchema>,
  meta: RequestMeta,
) {
  const { db } = deps;
  requirePlatformPermission(account, "platform.marketplace.moderate");
  const status = ({ approve: "approved", reject: "rejected", suspend: "suspended" } as const)[
    input.action
  ];
  const [row] = await db
    .update(marketplacePartners)
    .set({
      status,
      reviewNotes: input.notes || null,
      reviewedByUserId: account.user.id,
      updatedAt: new Date(),
    })
    .where(eq(marketplacePartners.userId, userId))
    .returning();
  if (!row) throw new AppError("NOT_FOUND", "Parceiro não encontrado.");
  if (status === "approved") await syncProfile(db, userId, row.kind, row.name);
  else {
    await db
      .update(lawyerProfiles)
      .set({ marketplaceStatus: status === "suspended" ? "suspended" : "draft" })
      .where(eq(lawyerProfiles.userId, userId));
    // O que ainda não virou contrato passa a outro parceiro.
    const open = await db
      .update(marketplaceRoutings)
      .set({ status: "released", reason: "Parceiro bloqueado pela equipe", updatedAt: new Date() })
      .where(
        and(
          eq(marketplaceRoutings.partnerUserId, userId),
          inArray(marketplaceRoutings.status, ["offered", "accepted"]),
          sql`exists (select 1 from ${marketplaceRequests} r where r.id = ${marketplaceRoutings.requestId} and r.status in ('open', 'receiving_proposals'))`,
        ),
      )
      .returning();
    for (const item of open) await routeRequest(deps, item.requestId);
  }
  await notifyUser(db, userId, {
    title: status === "approved" ? "Cadastro aprovado" : "Cadastro de parceiro revisado",
    message: status === "approved" ? "Você já pode receber solicitações." : input.notes,
    resourceType: "marketplace_partner",
    resourceId: userId,
  });
  await note(db, account, `partner_${input.action}`, userId, meta, { notes: input.notes });
  return routingDesk(db, account);
}

/** A equipe escolhe o parceiro, ou manda o sistema procurar de novo. */
export async function assignRequest(
  deps: TeamDeps,
  account: SessionAccount,
  requestId: string,
  partnerUserId: string | null,
  meta: RequestMeta,
) {
  const { db } = deps;
  requirePlatformPermission(account, "platform.marketplace.moderate");
  const [row] = await db
    .select({ request: marketplaceRequests, regulated: marketplaceServiceCategories.regulated })
    .from(marketplaceRequests)
    .innerJoin(
      marketplaceServiceCategories,
      eq(marketplaceServiceCategories.id, marketplaceRequests.categoryId),
    )
    .where(eq(marketplaceRequests.id, requestId));
  if (!row || row.request.status !== "open") {
    throw new AppError("CONFLICT", "Esta solicitação já tem proposta ou foi encerrada.");
  }
  if (row.regulated) await requireLegalRouting(db);
  const partner = partnerUserId
    ? await db.query.marketplacePartners.findFirst({
        where: and(
          eq(marketplacePartners.userId, partnerUserId),
          eq(marketplacePartners.status, "approved"),
        ),
      })
    : null;
  if (partnerUserId && !partner) throw new AppError("NOT_FOUND", "Parceiro não encontrado.");
  if (
    partner &&
    (partner.userId === row.request.requesterUserId || (row.regulated && partner.kind !== "legal"))
  ) {
    throw new AppError("CONFLICT", "Este parceiro não pode atender esta solicitação.");
  }
  const area = row.request.areaKey;
  if (partner && row.regulated && area && !partner.areaKeys.includes(area)) {
    throw new AppError("CONFLICT", `Este advogado não atua em ${legalAreaName(area)}.`);
  }
  await db
    .update(marketplaceRoutings)
    .set({ status: "released", reason: "Redistribuída pela equipe", updatedAt: new Date() })
    .where(
      and(
        eq(marketplaceRoutings.requestId, requestId),
        inArray(marketplaceRoutings.status, ["offered", "accepted"]),
      ),
    );
  if (partner) {
    const { responseHours } = await routingSettings(db);
    await offerTo(deps, row.request, partner.userId, responseHours, account.user.id);
  } else await routeRequest(deps, requestId);
  await note(db, account, "request_assigned", requestId, meta, { partnerUserId });
  return routingDesk(db, account);
}

/** Nome e inscrição de quem vai atender: o cliente vê antes de contratar. */
export async function credentials(db: AppDatabase, userIds: string[]) {
  if (userIds.length === 0) return new Map<string, { name: string; registration: string | null }>();
  const ids = [...new Set(userIds)];
  const [partners, people] = await Promise.all([
    db.query.marketplacePartners.findMany({ where: inArray(marketplacePartners.userId, ids) }),
    db
      .select({ id: profiles.userId, name: profiles.displayName })
      .from(profiles)
      .where(inArray(profiles.userId, ids)),
  ]);
  return new Map(
    ids.map((id) => {
      const partner = partners.find((row) => row.userId === id);
      return [
        id,
        {
          name: partner?.name ?? people.find((row) => row.id === id)?.name ?? "Profissional",
          registration: partner
            ? [partner.profession, partner.registration].filter(Boolean).join(", ")
            : null,
        },
      ] as const;
    }),
  );
}
