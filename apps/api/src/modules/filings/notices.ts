/** Busca de leilões e licitações: dados abertos do PNCP e lotes de leiloeiros parceiros. */
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  noticeAlerts,
  partnerAuctioneers,
  publicNotices,
  users,
  type AppDatabase,
} from "@verasjuris/database";
import type { EmailProvider } from "@verasjuris/email";
import { AppError } from "@verasjuris/types";
import type {
  auctioneerLotSchema,
  auctioneerSchema,
  noticeAlertSchema,
  NoticeKind,
  noticeQuerySchema,
} from "@verasjuris/validation";
import { and, asc, count, desc, eq, gt, ilike, inArray, lt, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type { RequestMeta } from "../auth/service.js";
import { dispatchTransactionalEmail } from "../email/dispatch.js";
import { EntitlementService } from "../finance/entitlement-service.js";
import { notifyUser } from "../inbox/service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { readSetting, writeSetting } from "../platform-admin/settings.js";

const FEATURE: Record<NoticeKind, string> = {
  auction: "notices.auctions",
  tender: "notices.tenders",
};
const PAGE = 20;
/** Quem não assina vê uma amostra, para saber o que há. */
const PREVIEW = 3;
const HOUR = 3_600_000;

const allowed = async (db: AppDatabase, organizationId: string, featureKey: string) =>
  (await new EntitlementService(db).checkFeature({ organizationId, featureKey })).allowed;

function requireMember(account: SessionAccount, organizationId: string): void {
  if (!account.memberships.some((item) => item.organizationId === organizationId)) {
    throw new AppError("NOT_FOUND", "Organização não encontrada.");
  }
}

/* ─── Sincronização ─── */

type Fetch = typeof fetch;
const API = "https://pncp.gov.br/api/consulta/v1/contratacoes/proposta";
/** Códigos do PNCP. Leilão primeiro: é o que menos muda e o que mais interessa aqui. */
const MODALITIES: Array<[code: number, kind: NoticeKind]> = [
  [1, "auction"],
  [13, "auction"],
  [6, "tender"],
  [4, "tender"],
  [8, "tender"],
];
const KEY = "notices_sync";
const PAGE_SIZE = 50;
type Cursor = { step: number; page: number; finishedAt: string | null; error?: string };

type Json = Record<string, unknown>;
const text = (value: unknown) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
/** O PNCP manda a hora de Brasília sem fuso. */
const instant = (value: unknown) => {
  const raw = text(value);
  const date = raw ? new Date(/Z|[+-]\d\d:\d\d$/.test(raw) ? raw : `${raw}-03:00`) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

export function readNotices(
  data: unknown,
  kind: NoticeKind,
): Array<typeof publicNotices.$inferInsert> {
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  return (data as Json[]).flatMap((row) => {
    const externalId = text(row.numeroControlePNCP);
    const closesAt = instant(row.dataEncerramentoProposta);
    const subject = text(row.objetoCompra);
    if (!externalId || !closesAt || !subject || seen.has(externalId)) return [];
    seen.add(externalId);
    const unit = (row.unidadeOrgao ?? {}) as Json;
    const agency = (row.orgaoEntidade ?? {}) as Json;
    const value = Number(row.valorTotalEstimado);
    return [
      {
        kind,
        source: "pncp",
        externalId,
        title: subject.slice(0, 180),
        description: subject.slice(0, 4_000),
        agency: text(agency.razaoSocial) || "Órgão não informado",
        modality: text(row.modalidadeNome),
        state: text(unit.ufSigla) || null,
        city: text(unit.municipioNome) || null,
        valueCents: Number.isFinite(value) && value > 0 ? Math.round(value * 100) : null,
        opensAt: instant(row.dataAberturaProposta),
        closesAt,
        url: `https://pncp.gov.br/app/editais/${text(agency.cnpj)}/${Number(row.anoCompra)}/${Number(row.sequencialCompra)}`,
      },
    ];
  });
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** O PNCP recusa rajadas com uma página de erro: espaça os pedidos e tenta de novo com calma. */
async function readPage(fetchImpl: Fetch, url: string, pauseMs: number): Promise<Json> {
  for (let attempt = 1; ; attempt += 1) {
    await pause(pauseMs * attempt ** 2);
    const res = await fetchImpl(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    // 204 = não há mais nada nesta modalidade.
    if (res.status === 204) return {};
    const body = res.ok ? ((await res.json().catch(() => null)) as Json | null) : null;
    if (body) return body;
    if (attempt === 3) {
      throw new Error(`O PNCP não respondeu agora (${res.status}). A carga continua sozinha.`);
    }
  }
}

/** Continua de onde parou, em fatias, e recomeça a cada seis horas. */
export async function syncNotices(
  db: AppDatabase,
  { fetchImpl = fetch as Fetch, budgetMs = 60_000, pages = 40, pauseMs = 700 } = {},
): Promise<string> {
  const saved = ((await readSetting(db, KEY))?.value ?? {}) as Partial<Cursor>;
  let { step = 0, page = 1 } = saved;
  if (step >= MODALITIES.length && Date.parse(saved.finishedAt ?? "") > Date.now() - 6 * HOUR) {
    return "em dia";
  }
  if (step >= MODALITIES.length) [step, page] = [0, 1];
  const until = new Date(Date.now() + 180 * 24 * HOUR)
    .toISOString()
    .slice(0, 10)
    .replaceAll("-", "");
  const stopAt = Date.now() + budgetMs;
  let total = 0;
  let error: string | undefined;
  for (let i = 0; i < pages && step < MODALITIES.length && Date.now() < stopAt; i += 1) {
    const [code, kind] = MODALITIES[step]!;
    try {
      const body = await readPage(
        fetchImpl,
        `${API}?dataFinal=${until}&codigoModalidadeContratacao=${code}&pagina=${page}&tamanhoPagina=${PAGE_SIZE}`,
        pauseMs,
      );
      const rows = readNotices(body.data, kind);
      if (rows.length) {
        await db
          .insert(publicNotices)
          .values(rows)
          .onConflictDoUpdate({
            target: [publicNotices.source, publicNotices.externalId],
            set: {
              title: sql`excluded.title`,
              description: sql`excluded.description`,
              valueCents: sql`excluded.value_cents`,
              opensAt: sql`excluded.opens_at`,
              closesAt: sql`excluded.closes_at`,
            },
          });
      }
      total += rows.length;
      if (page >= Number(body.totalPaginas ?? 0)) [step, page] = [step + 1, 1];
      else page += 1;
    } catch (failure) {
      error = failure instanceof Error ? failure.message.slice(0, 200) : "Falha.";
      break;
    }
  }
  const finished = step >= MODALITIES.length;
  await writeSetting(
    db,
    KEY,
    {
      step,
      page,
      finishedAt: finished ? new Date().toISOString() : (saved.finishedAt ?? null),
      ...(error ? { error } : {}),
    } satisfies Cursor,
    null,
  );
  await db
    .delete(publicNotices)
    .where(lt(publicNotices.closesAt, new Date(Date.now() - 7 * 24 * HOUR)));
  return error ?? `${total} avisos`;
}

/* ─── Busca ─── */

const like = (term: string) => `%${term.replace(/[\\%_]/g, "\\$&")}%`;
function matching(filter: {
  kind: string;
  q?: string | null | undefined;
  state?: string | null | undefined;
}) {
  return and(
    eq(publicNotices.kind, filter.kind),
    gt(publicNotices.closesAt, new Date()),
    ...(filter.state ? [eq(publicNotices.state, filter.state)] : []),
    // Cada palavra precisa aparecer em algum lugar, em qualquer ordem.
    ...(filter.q ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 6)
      .map((word) =>
        or(
          ilike(publicNotices.description, like(word)),
          ilike(publicNotices.title, like(word)),
          ilike(publicNotices.agency, like(word)),
          ilike(publicNotices.city, like(word)),
        ),
      ),
  );
}

const view = (row: typeof publicNotices.$inferSelect) => ({
  id: row.id,
  kind: row.kind,
  source: row.source,
  title: row.title,
  description: row.description,
  agency: row.agency,
  modality: row.modality,
  state: row.state,
  city: row.city,
  valueCents: row.valueCents,
  opensAt: row.opensAt?.toISOString() ?? null,
  closesAt: row.closesAt.toISOString(),
  url: row.url,
});

export async function searchNotices(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  query: z.output<typeof noticeQuerySchema>,
) {
  requireMember(account, organizationId);
  const open = await allowed(db, organizationId, FEATURE[query.kind]);
  const where = matching(query);
  const [rows, [total], alerts] = await Promise.all([
    db
      .select()
      .from(publicNotices)
      .where(where)
      .orderBy(asc(publicNotices.closesAt), asc(publicNotices.id))
      .limit(open ? PAGE : PREVIEW)
      .offset(open ? (query.page - 1) * PAGE : 0),
    db.select({ value: count() }).from(publicNotices).where(where),
    db.query.noticeAlerts.findMany({
      where: and(
        eq(noticeAlerts.organizationId, organizationId),
        eq(noticeAlerts.userId, account.user.id),
        eq(noticeAlerts.kind, query.kind),
      ),
      orderBy: desc(noticeAlerts.createdAt),
    }),
  ]);
  return {
    open,
    total: total?.value ?? 0,
    pageSize: PAGE,
    items: rows.map(view),
    alerts: alerts.map((item) => ({ id: item.id, terms: item.terms, state: item.state })),
  };
}

export async function createNoticeAlert(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  input: z.output<typeof noticeAlertSchema>,
) {
  requireMember(account, organizationId);
  if (!(await allowed(db, organizationId, FEATURE[input.kind]))) {
    throw new AppError("PLAN_LIMIT_REACHED", "Assine os alertas para receber avisos.");
  }
  if (!input.terms && !input.state) {
    throw new AppError("VALIDATION_ERROR", "Informe uma palavra ou um estado.");
  }
  const [used] = await db
    .select({ value: count() })
    .from(noticeAlerts)
    .where(eq(noticeAlerts.organizationId, organizationId));
  if ((used?.value ?? 0) >= 20) throw new AppError("RATE_LIMIT", "Você já tem 20 alertas.");
  await db.insert(noticeAlerts).values({ organizationId, userId: account.user.id, ...input });
}

export async function deleteNoticeAlert(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  id: string,
) {
  await db
    .delete(noticeAlerts)
    .where(
      and(
        eq(noticeAlerts.id, id),
        eq(noticeAlerts.organizationId, organizationId),
        eq(noticeAlerts.userId, account.user.id),
      ),
    );
}

/** Um resumo por dia para cada alerta com novidade, só para quem está com a assinatura em dia. */
export async function sendNoticeAlerts(deps: {
  db: AppDatabase;
  email?: EmailProvider | null | undefined;
  webOrigin?: string;
}): Promise<number> {
  const { db } = deps;
  const due = await db.query.noticeAlerts.findMany({
    where: and(
      inArray(noticeAlerts.kind, ["auction", "tender"]),
      lt(noticeAlerts.checkedAt, new Date(Date.now() - 20 * HOUR)),
    ),
    orderBy: asc(noticeAlerts.checkedAt),
    limit: 200,
  });
  let sent = 0;
  for (const alert of due) {
    const now = new Date();
    const kind = alert.kind as NoticeKind;
    if (await allowed(db, alert.organizationId, FEATURE[kind])) {
      const rows = await db
        .select()
        .from(publicNotices)
        .where(
          and(
            matching({ kind, q: alert.terms, state: alert.state }),
            gt(publicNotices.createdAt, alert.checkedAt),
          ),
        )
        .orderBy(asc(publicNotices.closesAt))
        .limit(100);
      if (rows.length) {
        const label = [alert.terms, alert.state].filter(Boolean).join(", ");
        const path =
          kind === "auction" ? "/app/leiloes/buscar" : "/app/oportunidades-publicas/buscar";
        const title = `${rows.length === 100 ? "Mais de 100" : rows.length} ${kind === "auction" ? "leilões novos" : "licitações novas"}`;
        await notifyUser(db, alert.userId, {
          title,
          message: label,
          resourceType: kind === "auction" ? "public_notice" : "public_tender",
          resourceId: null,
        });
        const person = await db.query.users.findFirst({ where: eq(users.id, alert.userId) });
        if (deps.email && person) {
          await dispatchTransactionalEmail(db, deps.email, {
            kind: "payment_update",
            to: person.email,
            subject: `${title}: ${label}`,
            text: [
              ...rows
                .slice(0, 10)
                .map(
                  (row) =>
                    `${row.title}\n${row.agency}, ${[row.city, row.state].filter(Boolean).join("/")}. Até ${row.closesAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`,
                ),
              `Ver todos: ${deps.webOrigin}${path}`,
            ].join("\n\n"),
            recipientUserId: person.id,
            organizationId: alert.organizationId,
            idempotencyKey: `notice_alert:${alert.id}:${now.toISOString().slice(0, 10)}`,
            category: "operational",
          }).catch(() => undefined);
        }
        sent += 1;
      }
    }
    await db.update(noticeAlerts).set({ checkedAt: now }).where(eq(noticeAlerts.id, alert.id));
  }
  return sent;
}

/* ─── Leiloeiro parceiro ─── */

export async function auctioneerPanel(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
) {
  requireMember(account, organizationId);
  const [person, subscribed, lots] = await Promise.all([
    db.query.partnerAuctioneers.findFirst({
      where: eq(partnerAuctioneers.userId, account.user.id),
    }),
    allowed(db, organizationId, "auctioneer.publish"),
    db.query.publicNotices.findMany({
      where: eq(publicNotices.auctioneerUserId, account.user.id),
      orderBy: desc(publicNotices.createdAt),
      limit: 200,
    }),
  ]);
  return {
    person: person
      ? {
          name: person.name,
          registration: person.registration,
          state: person.state,
          website: person.website,
          status: person.status,
        }
      : null,
    subscribed,
    lots: lots.map(view),
  };
}

export async function saveAuctioneer(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  input: z.output<typeof auctioneerSchema>,
  meta: RequestMeta,
) {
  requireMember(account, organizationId);
  const before = await db.query.partnerAuctioneers.findFirst({
    where: eq(partnerAuctioneers.userId, account.user.id),
  });
  // Mudou a matrícula, a conferência recomeça.
  const same = before?.registration === input.registration && before.state === input.state;
  const values = {
    ...input,
    organizationId,
    status: same ? before.status : ("pending" as const),
    updatedAt: new Date(),
  };
  await db
    .insert(partnerAuctioneers)
    .values({ userId: account.user.id, ...values })
    .onConflictDoUpdate({ target: partnerAuctioneers.userId, set: values });
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId,
    action: "auctioneer.saved",
    resourceType: "partner_auctioneer",
    resourceId: account.user.id,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { registration: input.registration, state: input.state },
  });
  return auctioneerPanel(db, account, organizationId);
}

export async function publishLot(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  input: z.output<typeof auctioneerLotSchema>,
) {
  const panel = await auctioneerPanel(db, account, organizationId);
  if (panel.person?.status !== "approved") {
    throw new AppError("CONFLICT", "Sua matrícula ainda não foi conferida.");
  }
  if (!panel.subscribed) {
    throw new AppError("PLAN_LIMIT_REACHED", "Assine o Leiloeiro parceiro para publicar lotes.");
  }
  await db.insert(publicNotices).values({
    kind: "auction",
    source: "leiloeiro",
    externalId: crypto.randomUUID(),
    auctioneerUserId: account.user.id,
    title: input.title,
    description: input.description,
    agency: `${panel.person.name}, matrícula ${panel.person.registration}/${panel.person.state}`,
    modality: "Leiloeiro oficial",
    state: input.state,
    city: input.city,
    valueCents: input.valueCents,
    closesAt: new Date(input.closesAt),
    url: input.url,
  });
  return auctioneerPanel(db, account, organizationId);
}

export async function removeLot(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  id: string,
) {
  await db
    .delete(publicNotices)
    .where(and(eq(publicNotices.id, id), eq(publicNotices.auctioneerUserId, account.user.id)));
  return auctioneerPanel(db, account, organizationId);
}

export async function listAuctioneers(db: AppDatabase, account: SessionAccount) {
  requirePlatformPermission(account, "platform.commercial.read");
  const rows = await db.query.partnerAuctioneers.findMany({
    orderBy: desc(partnerAuctioneers.updatedAt),
    limit: 200,
  });
  return {
    items: rows.map((row) => ({
      userId: row.userId,
      name: row.name,
      registration: row.registration,
      state: row.state,
      website: row.website,
      status: row.status,
    })),
    sync: (await readSetting(db, KEY))?.value ?? null,
  };
}

export async function decideAuctioneer(
  db: AppDatabase,
  account: SessionAccount,
  userId: string,
  approve: boolean,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.payments.approve");
  const [row] = await db
    .update(partnerAuctioneers)
    .set({ status: approve ? "approved" : "refused", updatedAt: new Date() })
    .where(eq(partnerAuctioneers.userId, userId))
    .returning();
  if (!row) throw new AppError("NOT_FOUND", "Leiloeiro não encontrado.");
  // Recusado sai da busca na hora.
  if (!approve) await db.delete(publicNotices).where(eq(publicNotices.auctioneerUserId, userId));
  await recordAudit(db, {
    actorUserId: account.user.id,
    organizationId: row.organizationId,
    action: approve ? "platform.auctioneer_approved" : "platform.auctioneer_refused",
    resourceType: "partner_auctioneer",
    resourceId: userId,
    source: "api",
    requestId: meta.requestId,
    ip: meta.ip,
    after: { registration: row.registration, state: row.state },
  });
  await notifyUser(db, userId, {
    title: approve ? "Matrícula conferida" : "Cadastro de leiloeiro recusado",
    message: approve ? "Você já pode publicar lotes." : "Confira os dados e envie de novo.",
    resourceType: "auctioneer",
    resourceId: null,
  });
  return listAuctioneers(db, account);
}
