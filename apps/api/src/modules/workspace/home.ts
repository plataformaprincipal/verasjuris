/** Painel montável: cada bloco lê dado real e só existe para quem tem a permissão. */
import type { SessionAccount } from "@verasjuris/auth";
import {
  aiCreditWallets,
  calendarEvents,
  contracts,
  courtCommunications,
  crmClients,
  deadlines,
  documents,
  legalMatters,
  marketplacePartners,
  marketplaceRequests,
  marketplaceRoutings,
  receivables,
  studyCards,
  tasks,
  userDashboards,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import {
  DEFAULT_WIDGETS,
  WIDGETS,
  type OnboardingPersona,
  type WidgetKey,
} from "@verasjuris/validation";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lte,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { spaceTotals } from "../backoffice/spaces.js";
import { today } from "../backoffice/rules.js";

const NEEDS: Partial<Record<WidgetKey, string>> = {
  prazos: "deadline.read",
  agenda: "calendar.read",
  tarefas: "task.read",
  casos: "matter.read",
  intimacoes: "judicial_process.read",
  clientes: "crm.read",
  receber: "finance.read",
  contratos: "contract.read",
  documentos: "document.read",
};
export type Item = { title: string; detail: string | null; at: string | null; href: string };
type Data = { total: number | null; items: Item[]; href: string; amountCents?: number };

export function memberOf(account: SessionAccount, organizationId: string) {
  const found = account.memberships.find(
    (item) =>
      item.organizationId === organizationId &&
      item.membershipStatus === "active" &&
      item.organizationStatus === "active",
  );
  if (!found) throw new AppError("NOT_FOUND", "Organização não encontrada.");
  return found;
}
type Member = ReturnType<typeof memberOf>;

const iso = (date: Date | null) => date?.toISOString() ?? null;
const PERSON = (row: {
  fullName: string | null;
  tradeName: string | null;
  legalName: string | null;
}) => row.fullName ?? row.tradeName ?? row.legalName ?? "Cliente";

const READERS: Partial<
  Record<WidgetKey, (db: AppDatabase, account: SessionAccount, member: Member) => Promise<Data>>
> = {
  async prazos(db, _account, { organizationId }) {
    const due = sql<Date>`coalesce(${deadlines.confirmedDueAt}, ${deadlines.calculatedDueAt})`;
    const where = and(
      eq(deadlines.organizationId, organizationId),
      inArray(deadlines.status, ["suggested", "pending_confirmation", "confirmed"]),
    );
    const [rows, [n]] = await Promise.all([
      db.query.deadlines.findMany({ where, orderBy: sql`${due} asc nulls last`, limit: 5 }),
      db.select({ n: count() }).from(deadlines).where(where),
    ]);
    return {
      total: n?.n ?? 0,
      href: "/app/prazos",
      items: rows.map((row) => ({
        title: row.title,
        detail: row.status === "confirmed" ? "Confirmado" : "A conferir",
        at: iso(row.confirmedDueAt ?? row.calculatedDueAt),
        href: `/app/prazos/${row.id}`,
      })),
    };
  },
  async agenda(db, _account, { organizationId }) {
    const now = new Date();
    const rows = await db.query.calendarEvents.findMany({
      where: and(
        eq(calendarEvents.organizationId, organizationId),
        gte(calendarEvents.endsAt, now),
        lte(calendarEvents.startsAt, new Date(now.getTime() + 14 * 86_400_000)),
        notInArray(calendarEvents.status, ["cancelled", "completed"]),
      ),
      orderBy: asc(calendarEvents.startsAt),
      limit: 50,
    });
    return {
      total: rows.length,
      href: "/app/agenda",
      items: rows.slice(0, 5).map((row) => ({
        title: row.title,
        detail: row.locationText ?? (row.meetingUrl ? "On-line" : null),
        at: iso(row.startsAt),
        href: "/app/agenda",
      })),
    };
  },
  async tarefas(db, _account, { organizationId, membershipId }) {
    const where = and(
      eq(tasks.organizationId, organizationId),
      inArray(tasks.status, ["todo", "in_progress", "waiting", "blocked"]),
      or(
        eq(tasks.responsibleMembershipId, membershipId),
        and(
          sql`${tasks.responsibleMembershipId} is null`,
          eq(tasks.createdByMembershipId, membershipId),
        ),
      ),
    );
    const [rows, [n]] = await Promise.all([
      db.query.tasks.findMany({ where, orderBy: sql`${tasks.dueAt} asc nulls last`, limit: 5 }),
      db.select({ n: count() }).from(tasks).where(where),
    ]);
    return {
      total: n?.n ?? 0,
      href: "/app/tarefas",
      items: rows.map((row) => ({
        title: row.title,
        detail: row.priority === "urgent" ? "Urgente" : row.priority === "high" ? "Alta" : null,
        at: iso(row.dueAt),
        href: `/app/tarefas/${row.id}`,
      })),
    };
  },
  async casos(db, _account, { organizationId }) {
    const where = and(
      eq(legalMatters.organizationId, organizationId),
      eq(legalMatters.matterScope, "customer"),
      notInArray(legalMatters.status, ["closed", "archived"]),
    );
    const [rows, [n]] = await Promise.all([
      db.query.legalMatters.findMany({ where, orderBy: desc(legalMatters.updatedAt), limit: 5 }),
      db.select({ n: count() }).from(legalMatters).where(where),
    ]);
    return {
      total: n?.n ?? 0,
      href: "/app/casos",
      items: rows.map((row) => ({
        title: row.title,
        detail: row.internalReference,
        at: null,
        href: `/app/casos/${row.id}`,
      })),
    };
  },
  async intimacoes(db, _account, { organizationId }) {
    const where = and(
      eq(courtCommunications.organizationId, organizationId),
      eq(courtCommunications.status, "new"),
    );
    const [rows, [n]] = await Promise.all([
      db.query.courtCommunications.findMany({
        where,
        orderBy: desc(courtCommunications.capturedAt),
        limit: 5,
      }),
      db.select({ n: count() }).from(courtCommunications).where(where),
    ]);
    return {
      total: n?.n ?? 0,
      href: "/app/intimacoes",
      items: rows.map((row) => ({
        title: row.processNumberMasked ?? row.processNumber ?? "Comunicação",
        detail: [row.tribunal, row.communicationType].filter(Boolean).join(", ") || null,
        at: iso(row.capturedAt),
        href: "/app/intimacoes",
      })),
    };
  },
  async clientes(db, _account, { organizationId }) {
    const where = and(
      eq(crmClients.organizationId, organizationId),
      eq(crmClients.status, "active"),
    );
    const [rows, [n]] = await Promise.all([
      db.query.crmClients.findMany({ where, orderBy: desc(crmClients.createdAt), limit: 5 }),
      db.select({ n: count() }).from(crmClients).where(where),
    ]);
    return {
      total: n?.n ?? 0,
      href: "/app/crm/clientes",
      items: rows.map((row) => ({
        title: PERSON(row),
        detail: null,
        at: null,
        href: `/app/crm/clientes/${row.id}`,
      })),
    };
  },
  async receber(db, _account, { organizationId }) {
    const [row] = await db
      .select({
        n: count(),
        open: sql<string>`coalesce(sum(${receivables.amountCents} - ${receivables.amountPaidCents}), 0)::text`,
      })
      .from(receivables)
      .where(
        and(
          eq(receivables.organizationId, organizationId),
          inArray(receivables.status, ["open", "partial", "overdue"]),
        ),
      );
    return {
      total: row?.n ?? 0,
      amountCents: Number(row?.open ?? 0),
      items: [],
      href: "/app/financeiro",
    };
  },
  async contratos(db, _account, { organizationId }) {
    const where = and(
      eq(contracts.organizationId, organizationId),
      notInArray(contracts.status, ["terminated", "cancelled", "archived", "expired"]),
    );
    const [rows, [n]] = await Promise.all([
      db.query.contracts.findMany({
        where,
        orderBy: sql`${contracts.expirationDate} asc nulls last`,
        limit: 5,
      }),
      db.select({ n: count() }).from(contracts).where(where),
    ]);
    return {
      total: n?.n ?? 0,
      href: "/app/contratos",
      items: rows.map((row) => ({
        title: row.title,
        detail: row.expirationDate ? "Vence em" : null,
        at: iso(row.expirationDate),
        href: `/app/contratos/${row.id}`,
      })),
    };
  },
  async documentos(db, _account, { organizationId }) {
    const rows = await db.query.documents.findMany({
      where: and(
        eq(documents.organizationId, organizationId),
        // Restritos e confidenciais têm porta própria e não aparecem em resumo.
        eq(documents.confidentialityLevel, "normal"),
        ne(documents.status, "archived"),
      ),
      orderBy: desc(documents.updatedAt),
      limit: 5,
    });
    return {
      total: null,
      href: "/app/documentos",
      items: rows.map((row) => ({
        title: row.title,
        detail: null,
        at: iso(row.updatedAt),
        href: `/app/documentos/${row.id}`,
      })),
    };
  },
  async solicitacoes(db, account) {
    const rows = await db.query.marketplaceRequests.findMany({
      where: and(
        eq(marketplaceRequests.requesterUserId, account.user.id),
        inArray(marketplaceRequests.status, ["open", "receiving_proposals", "in_progress"]),
        isNotNull(marketplaceRequests.routingStatus),
      ),
      orderBy: desc(marketplaceRequests.updatedAt),
      limit: 20,
    });
    const text: Record<string, string> = {
      searching: "Procurando profissional",
      offered: "Esperando resposta",
      accepted: "Preparando a proposta",
      no_partner: "Sem profissional disponível",
      legal_hold: "Em espera",
    };
    return {
      total: rows.length,
      href: "/app/marketplace?aba=orcamentos",
      items: rows.slice(0, 5).map((row) => ({
        title: row.title,
        detail:
          row.status === "open"
            ? (text[row.routingStatus ?? ""] ?? null)
            : row.status === "receiving_proposals"
              ? "Proposta para você decidir"
              : "Contratada",
        at: iso(row.updatedAt),
        href: "/app/marketplace?aba=orcamentos",
      })),
    };
  },
  async parceiro(db, account) {
    const [partner, offers] = await Promise.all([
      db.query.marketplacePartners.findFirst({
        where: eq(marketplacePartners.userId, account.user.id),
      }),
      db
        .select({ routing: marketplaceRoutings, title: marketplaceRequests.title })
        .from(marketplaceRoutings)
        .innerJoin(marketplaceRequests, eq(marketplaceRequests.id, marketplaceRoutings.requestId))
        .where(
          and(
            eq(marketplaceRoutings.partnerUserId, account.user.id),
            eq(marketplaceRoutings.status, "offered"),
          ),
        )
        .orderBy(asc(marketplaceRoutings.expiresAt)),
    ]);
    const href = "/app/marketplace?aba=atender";
    return {
      total: partner ? offers.length : null,
      href,
      items: partner
        ? offers.slice(0, 5).map((row) => ({
            title: row.title,
            detail: "Responda até",
            at: iso(row.routing.expiresAt),
            href,
          }))
        : [{ title: "Complete seu cadastro para receber", detail: null, at: null, href }],
    };
  },
  async cartoes(db, account) {
    const [row] = await db
      .select({
        total: count(),
        due: sql<number>`count(*) filter (where ${studyCards.dueOn} <= ${today()})::int`,
      })
      .from(studyCards)
      .where(eq(studyCards.userId, account.user.id));
    return {
      total: row?.due ?? 0,
      href: "/app/estudos",
      items: row?.total
        ? []
        : [{ title: "Crie seu primeiro cartão", detail: null, at: null, href: "/app/estudos" }],
    };
  },
  async espacos(db, account, { organizationId }) {
    const spaces = await spaceTotals(db, account, organizationId);
    return {
      total: spaces.length,
      href: "/app/espacos",
      items: spaces.slice(0, 6).map((space) => ({
        title: space.name,
        detail: `${space.total} ${space.total === 1 ? "registro" : "registros"}`,
        at: null,
        href: `/app/espacos/${space.key}`,
      })),
    };
  },
  async creditos(db, _account, { organizationId }) {
    const wallet = await db.query.aiCreditWallets.findFirst({
      where: eq(aiCreditWallets.organizationId, organizationId),
    });
    return { total: wallet?.balanceCredits ?? 0, items: [], href: "/app/assinatura" };
  },
};

const offered = (member: Member): WidgetKey[] =>
  (Object.keys(WIDGETS) as WidgetKey[]).filter((key) => {
    const needed = NEEDS[key];
    return !needed || member.permissions.includes(needed);
  });

export async function readHome(db: AppDatabase, account: SessionAccount, organizationId: string) {
  const member = memberOf(account, organizationId);
  const saved = await db.query.userDashboards.findFirst({
    where: and(
      eq(userDashboards.userId, account.user.id),
      eq(userDashboards.organizationId, organizationId),
    ),
  });
  const available = offered(member);
  const persona = (member.persona ?? "default") as OnboardingPersona | "default";
  const layout = (saved?.widgets ?? DEFAULT_WIDGETS[persona] ?? DEFAULT_WIDGETS.default).filter(
    (item) => available.includes(item.key as WidgetKey),
  ) as Array<{ key: WidgetKey; wide: boolean }>;
  const widgets = await Promise.all(
    layout.map(async (item) => {
      const read = READERS[item.key];
      // Um bloco com falha avisa no próprio lugar e não derruba o painel.
      const data = read
        ? await read(db, account, member).catch((error: unknown) => {
            console.error("bloco do painel falhou", item.key, error);
            return "failed" as const;
          })
        : null;
      return { ...item, data: data === "failed" ? null : data, failed: data === "failed" };
    }),
  );
  return { persona: member.persona, custom: Boolean(saved), available, widgets };
}

export async function saveHome(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  widgets: Array<{ key: WidgetKey; wide: boolean }> | null,
) {
  memberOf(account, organizationId);
  const mine = and(
    eq(userDashboards.userId, account.user.id),
    eq(userDashboards.organizationId, organizationId),
  );
  if (!widgets) await db.delete(userDashboards).where(mine);
  else {
    await db
      .insert(userDashboards)
      .values({ userId: account.user.id, organizationId, widgets })
      .onConflictDoUpdate({
        target: [userDashboards.userId, userDashboards.organizationId],
        set: { widgets, updatedAt: new Date() },
      });
  }
  return readHome(db, account, organizationId);
}
