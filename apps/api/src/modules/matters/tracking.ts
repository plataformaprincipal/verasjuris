/** Acompanhamento: o que está em andamento, de qualquer origem, em uma lista só. */
import type { DatajudProvider } from "@verasjuris/ai";
import {
  assistedRequests,
  filings,
  judicialMovements,
  judicialProcesses,
  legalMatters,
  organizationClientUsers,
  organizationMembers,
  practiceRecords,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import {
  ASSISTED_STATUS_LABELS,
  EXTERNAL_CASE_KEY,
  FILING_STATUS,
  ORDER_STAGE,
} from "@verasjuris/validation";
import { and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { storeDatajud } from "../court-communications/service.js";
import { notifyUser } from "../inbox/service.js";
import type { AsUser } from "../assistant/tools.js";
import { requireMember, type Who } from "../practice/records.js";

/* ─── Processo judicial: o Datajud é lido sozinho, uma vez por dia ─── */

const PER_RUN = 40;
export async function trackProcesses(
  db: AppDatabase,
  datajud: () => Promise<DatajudProvider | null>,
  deadlineAt: number,
): Promise<string> {
  const provider = await datajud();
  if (!provider) return "Datajud sem chave";
  const rows = await db.query.judicialProcesses.findMany({
    where: and(
      eq(judicialProcesses.status, "active"),
      eq(judicialProcesses.confidentialityLevel, "public"),
      or(
        isNull(judicialProcesses.sourceUpdatedAt),
        lt(judicialProcesses.sourceUpdatedAt, new Date(Date.now() - 22 * 3_600_000)),
      ),
    ),
    orderBy: sql`${judicialProcesses.sourceUpdatedAt} asc nulls first`,
    limit: PER_RUN,
  });
  let done = 0;
  let news = 0;
  for (const row of rows) {
    if (Date.now() > deadlineAt) break;
    try {
      const records = await provider.fetchByNumber(row.cnjNumberNormalized);
      const found = records.length ? await storeDatajud(db, row, records, null) : null;
      if (!found) {
        // Não encontrado também conta como lido: volta para o fim da fila.
        await db
          .update(judicialProcesses)
          .set({ sourceUpdatedAt: new Date() })
          .where(eq(judicialProcesses.id, row.id));
      }
      // A primeira leitura traz o passado inteiro: isso não é novidade.
      if (found?.created && row.sourceUpdatedAt) {
        news += 1;
        await announce(db, row, found.news ?? "Nova movimentação");
      }
      done += 1;
    } catch {
      // Fora do ar: para aqui e tenta tudo de novo na próxima rodada.
      return `${done} lidos, ${news} com novidade, Datajud parou de responder`;
    }
  }
  return `${done} lidos, ${news} com novidade`;
}

/** Avisa quem cadastrou e o cliente que tem acesso ao portal. */
async function announce(
  db: AppDatabase,
  process: typeof judicialProcesses.$inferSelect,
  news: string,
) {
  const [owner, clients] = await Promise.all([
    process.createdByMembershipId
      ? db.query.organizationMembers.findFirst({
          where: and(
            eq(organizationMembers.id, process.createdByMembershipId),
            eq(organizationMembers.status, "active"),
          ),
          columns: { userId: true },
        })
      : null,
    db
      .select({ userId: organizationClientUsers.userId })
      .from(organizationClientUsers)
      .innerJoin(legalMatters, eq(legalMatters.clientId, organizationClientUsers.crmClientId))
      .where(
        and(
          eq(legalMatters.id, process.legalMatterId),
          eq(organizationClientUsers.organizationId, process.organizationId),
        ),
      ),
  ]);
  for (const userId of new Set([owner?.userId, ...clients.map((item) => item.userId)])) {
    if (!userId) continue;
    await notifyUser(db, userId, {
      title: "Novidade no processo",
      message: `${process.cnjNumber}: ${news}`,
      resourceType: "judicial_process",
      resourceId: process.id,
    }).catch(() => null);
  }
}

/* ─── Quadro de acompanhamento ─── */

export type TrackedItem = {
  id: string;
  kind: "processo" | "extrajudicial" | "orgao" | "contratado" | "externo" | "gemeo";
  title: string;
  status: string;
  news: string | null;
  at: string;
  href: string;
  /** Atualiza sozinho, ou depende da equipe ou da própria pessoa. */
  by: "automatico" | "equipe" | "voce" | "profissional";
  open: boolean;
};
type Process = {
  id: string;
  matterId?: string;
  legalMatterId?: string;
  cnjNumber: string;
  status: string;
};

export async function trackingBoard(db: AppDatabase, who: Who & { api: AsUser }) {
  requireMember(who);
  const { organizationId } = who;
  const userId = who.account.user.id;
  const org = `/v1/organizations/${organizationId}`;
  // Sem permissão ou fora do ar, a parte fica vazia e o resto aparece.
  const quiet = <T>(task: Promise<T>, empty: T) =>
    task.catch((error: unknown) => {
      if (error instanceof AppError) return empty;
      throw error;
    });
  const [visible, mine, requests, orders, twins] = await Promise.all([
    quiet(
      who.api<{ items?: Process[]; processes?: Process[] }>(
        "GET",
        `${org}/judicial-processes?limit=100`,
      ),
      {},
    ),
    db.query.filings.findMany({
      where: and(eq(filings.organizationId, organizationId), eq(filings.userId, userId)),
      orderBy: desc(filings.updatedAt),
      limit: 100,
    }),
    db.query.assistedRequests.findMany({
      where: and(
        eq(assistedRequests.organizationId, organizationId),
        eq(assistedRequests.createdByUserId, userId),
      ),
      orderBy: desc(assistedRequests.updatedAt),
      limit: 100,
    }),
    quiet(
      who.api<{
        items: Array<{
          id: string;
          title: string;
          status: string;
          role: string;
          with: string;
          createdAt: string;
        }>;
      }>("GET", "/v1/marketplace/orders"),
      { items: [] },
    ),
    db.query.practiceRecords.findMany({
      where: and(
        eq(practiceRecords.organizationId, organizationId),
        eq(practiceRecords.userId, userId),
        eq(practiceRecords.kind, "twin"),
        eq(practiceRecords.status, "ready"),
      ),
      columns: { id: true, title: true, updatedAt: true },
    }),
  ]);
  const ids = (visible.items ?? visible.processes ?? []).map((item) => item.id);
  const processes = ids.length
    ? await db.query.judicialProcesses.findMany({
        where: and(
          eq(judicialProcesses.organizationId, organizationId),
          inArray(judicialProcesses.id, ids),
        ),
      })
    : [];
  const latest = ids.length
    ? await db
        .selectDistinctOn([judicialMovements.judicialProcessId], {
          id: judicialMovements.judicialProcessId,
          title: judicialMovements.title,
          at: judicialMovements.occurredAt,
        })
        .from(judicialMovements)
        .where(inArray(judicialMovements.judicialProcessId, ids))
        .orderBy(judicialMovements.judicialProcessId, desc(judicialMovements.occurredAt))
    : [];
  const items: TrackedItem[] = [
    ...processes.map((item): TrackedItem => {
      const last = latest.find((row) => row.id === item.id);
      return {
        id: item.id,
        kind: "processo",
        title: `Processo ${item.cnjNumber}`,
        status: item.status === "active" ? "Em andamento" : "Encerrado",
        news: last?.title ?? null,
        at: (last?.at ?? item.updatedAt).toISOString(),
        href: `/app/casos/${item.legalMatterId}`,
        by: item.confidentialityLevel === "public" ? "automatico" : "voce",
        open: item.status === "active",
      };
    }),
    ...mine.map(
      (item): TrackedItem => ({
        id: item.id,
        kind: item.serviceKey === EXTERNAL_CASE_KEY ? "externo" : "extrajudicial",
        title: item.title,
        status: FILING_STATUS[item.status as keyof typeof FILING_STATUS] ?? item.status,
        news: item.protocol ? `Protocolo ${item.protocol}` : null,
        at: item.updatedAt.toISOString(),
        href: `/app/extrajudicial/${item.id}`,
        by: "equipe",
        open: !["done", "cancelled"].includes(item.status),
      }),
    ),
    ...requests.map(
      (item): TrackedItem => ({
        id: item.id,
        kind: "orgao",
        title: item.title,
        status: ASSISTED_STATUS_LABELS[item.status],
        news: item.protocolNumber ? `Protocolo ${item.protocolNumber}` : null,
        at: item.updatedAt.toISOString(),
        href: `/app/assistido/pedido/${item.id}`,
        by: "voce",
        open: item.status !== "closed",
      }),
    ),
    ...orders.items.map(
      (item): TrackedItem => ({
        id: item.id,
        kind: "contratado",
        title: item.title,
        status: ORDER_STAGE[item.status as keyof typeof ORDER_STAGE]?.text ?? item.status,
        news: `${item.role === "partner" ? "Cliente" : "Profissional"}: ${item.with}`,
        at: item.createdAt,
        href: `/app/marketplace/pedidos/${item.id}`,
        by: "profissional",
        open: !["completed", "cancelled", "refunded"].includes(item.status),
      }),
    ),
    ...twins.map(
      (item): TrackedItem => ({
        id: item.id,
        kind: "gemeo",
        title: item.title,
        status: "Análise em dia",
        news: null,
        at: item.updatedAt.toISOString(),
        href: `/app/estrategia/${item.id}`,
        by: "automatico",
        open: true,
      }),
    ),
  ];
  return { items: items.sort((a, b) => b.at.localeCompare(a.at)) };
}
