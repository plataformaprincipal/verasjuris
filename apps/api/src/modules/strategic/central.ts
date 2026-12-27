/** Mesa da Strategic Intelligence: central de números, oportunidades, gêmeos e administração. */
import type { SessionAccount } from "@verasjuris/auth";
import {
  aiUsage,
  organizationMembers,
  practiceRecords,
  publicDecisions,
  strategicOpportunities,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import {
  confidence,
  EVIDENCE_KINDS,
  findBody,
  findTool,
  interval,
  STRATEGIC_PLAN_FEATURE,
  STRATEGIC_TOOLS,
  TOPIC_BODIES,
  toolSku,
  type centralQuerySchema,
  type opportunitySchema,
} from "@verasjuris/validation";
import {
  and,
  count,
  desc,
  eq,
  gte,
  ilike,
  isNotNull,
  lte,
  like,
  sql,
  sum,
  type SQL,
} from "drizzle-orm";
import type { z } from "zod";
import { PREPAID } from "../ai/governor.js";
import { escapeLike } from "../ai/shared.js";
import { buildFile, FILE_MIME } from "../assistant/files.js";
import type { RequestMeta } from "../auth/service.js";
import { writeSetting } from "../platform-admin/settings.js";
import { feature, requireMember, type Who } from "../practice/records.js";
import { activePrice, loadProducts } from "../store/service.js";
import { coverage, plain } from "./sources.js";
import {
  isProfessional,
  listTools,
  quota,
  refreshTwin,
  STRATEGIC_KEY,
  strategicSettings,
  type StrategicSettings,
  type ToolDeps,
} from "./tools.js";

export async function desk(deps: ToolDeps, who: Who) {
  requireMember(who);
  const { db } = deps.hub;
  const [items, plan, professional, settings, products, opportunities] = await Promise.all([
    listTools(deps, who),
    quota(db, who.organizationId),
    isProfessional(deps, who.account.user.id),
    strategicSettings(db),
    loadProducts(db),
    totals(db, who),
  ]);
  return {
    items,
    plan,
    professional,
    off: settings.off,
    prices: Object.fromEntries(
      products
        .filter((item) => item.key.startsWith("SI_"))
        .map((item) => [item.key, activePrice(item, "one_time") ?? activePrice(item, "monthly")]),
    ),
    opportunities,
  };
}

/* ─── Oportunidades ─── */

const mine = (who: Who) =>
  and(
    eq(strategicOpportunities.organizationId, who.organizationId),
    eq(strategicOpportunities.userId, who.account.user.id),
  );
async function totals(db: AppDatabase, who: Who) {
  const [row] = await db
    .select({
      count: count(),
      potential: sum(strategicOpportunities.potentialCents),
      recognized: sum(strategicOpportunities.recognizedCents),
      received: sum(strategicOpportunities.receivedCents),
      fee: sum(strategicOpportunities.feeCents),
    })
    .from(strategicOpportunities)
    .where(and(mine(who), sql`${strategicOpportunities.status} <> 'descartado'`));
  return {
    count: row?.count ?? 0,
    potential: Number(row?.potential ?? 0),
    recognized: Number(row?.recognized ?? 0),
    received: Number(row?.received ?? 0),
    fee: Number(row?.fee ?? 0),
  };
}
export async function listOpportunities(deps: ToolDeps, who: Who) {
  requireMember(who);
  const { db } = deps.hub;
  const [items, total] = await Promise.all([
    db.query.strategicOpportunities.findMany({
      where: mine(who),
      orderBy: desc(strategicOpportunities.createdAt),
      limit: 500,
    }),
    totals(db, who),
  ]);
  return {
    total,
    items: items.map((item) => ({
      ...item,
      tool: findTool(item.toolKey)?.name ?? "Lançada por você",
    })),
  };
}
type OpportunityInput = z.output<typeof opportunitySchema>;
export async function saveOpportunity(
  deps: ToolDeps,
  who: Who,
  input: OpportunityInput,
  id?: string,
) {
  requireMember(who);
  const { db } = deps.hub;
  if (!id) {
    await db.insert(strategicOpportunities).values({
      ...input,
      organizationId: who.organizationId,
      userId: who.account.user.id,
      toolKey: "manual",
    });
  } else {
    const changed = await db
      .update(strategicOpportunities)
      .set({ ...input, updatedAt: new Date() })
      .where(and(eq(strategicOpportunities.id, id), mine(who)))
      .returning({ id: strategicOpportunities.id });
    if (!changed.length) throw new AppError("NOT_FOUND", "Não encontramos esta oportunidade.");
  }
  return listOpportunities(deps, who);
}
export async function removeOpportunity(deps: ToolDeps, who: Who, id: string) {
  requireMember(who);
  await deps.hub.db
    .delete(strategicOpportunities)
    .where(and(eq(strategicOpportunities.id, id), mine(who)));
  return listOpportunities(deps, who);
}

/* ─── Central de jurimetria ─── */

type CentralQuery = z.output<typeof centralQuerySchema>;
/** Abaixo disso, o percentual enganaria: mostra só a contagem. */
const SMALL = 5;
export async function central(deps: ToolDeps, who: Who, query: CentralQuery) {
  requireMember(who);
  const { db } = deps.hub;
  const open = (await feature(db, who.organizationId, STRATEGIC_PLAN_FEATURE)).allowed;
  const { by, ...filters } = query;
  if (!open && (by !== "court" || Object.values(filters).some(Boolean))) {
    throw new AppError(
      "PLAN_LIMIT_REACHED",
      "Os filtros da central fazem parte dos planos Strategic.",
    );
  }
  const t = publicDecisions;
  const where: SQL[] = [isNotNull(t.outcome)];
  if (query.court)
    where.push(eq(t.court, findBody(query.court)?.court ?? query.court.toUpperCase()));
  if (query.author) where.push(like(t.author, `%${escapeLike(plain(query.author))}%`));
  if (query.subject) {
    for (const word of query.subject
      .split(/\s+/)
      .filter((item) => item.length > 2)
      .slice(0, 6)) {
      where.push(ilike(t.excerpt, `%${escapeLike(word)}%`));
    }
  }
  if (query.outcome) where.push(eq(t.outcome, query.outcome));
  if (query.evidence) where.push(sql`${query.evidence} = any(${t.evidence})`);
  if (query.from) where.push(gte(t.decidedOn, query.from));
  if (query.to) where.push(lte(t.decidedOn, query.to));
  const key = {
    court: sql<string>`${t.court}`,
    body: sql<string>`${t.court} || ', ' || coalesce(${t.body}, 'órgão não informado')`,
    author: sql<string>`coalesce(${t.author}, 'não informado')`,
    class: sql<string>`coalesce(nullif(${t.className}, ''), 'não informada')`,
    month: sql<string>`substr(${t.decidedOn}, 1, 7)`,
    evidence: sql<string>`unnest(${t.evidence})`,
  }[by];
  const picked = db
    .select({
      label: key.as("label"),
      won: sql<number>`(${t.outcome} in ('granted','partial'))::int`.as("won"),
      lost: sql<number>`(${t.outcome} = 'denied')::int`.as("lost"),
      value: t.valueCents,
    })
    .from(t)
    .where(and(...where))
    .as("picked");
  const [rows, [base]] = await Promise.all([
    db
      .select({
        label: picked.label,
        total: count(),
        won: sql<number>`sum(${picked.won})::int`,
        lost: sql<number>`sum(${picked.lost})::int`,
        middle: sql<number | null>`percentile_cont(0.5) within group (order by ${picked.value})`,
        values: count(picked.value),
      })
      .from(picked)
      .groupBy(picked.label)
      .orderBy(by === "month" ? desc(picked.label) : desc(count()))
      .limit(60),
    db
      .select({
        total: count(),
        read: count(t.outcome),
        first: sql<string | null>`min(${t.decidedOn})`,
        last: sql<string | null>`max(${t.decidedOn})`,
      })
      .from(t),
  ]);
  return {
    open,
    by,
    base: base!,
    courts: TOPIC_BODIES.map((item) => ({ key: item.key, name: item.name })),
    rows: rows.map((row) => {
      const decided = row.won + row.lost;
      const range = decided >= SMALL ? interval(row.won, decided) : null;
      return {
        label:
          by === "evidence"
            ? (EVIDENCE_KINDS[row.label as keyof typeof EVIDENCE_KINDS] ?? row.label)
            : row.label,
        total: row.total,
        decided,
        won: row.won,
        rate: range ? row.won / decided : null,
        low: range?.low ?? null,
        high: range?.high ?? null,
        confidence: confidence(decided),
        middleCents: row.values >= 3 && row.middle !== null ? Math.round(Number(row.middle)) : null,
      };
    }),
  };
}
export async function centralFile(
  deps: ToolDeps,
  who: Who,
  query: CentralQuery,
  format: "xlsx" | "csv",
) {
  const { rows, open } = await central(deps, who, query);
  if (!open)
    throw new AppError("PLAN_LIMIT_REACHED", "A exportação faz parte dos planos Strategic.");
  const whole = (value: number | null) =>
    value === null ? "Amostra pequena" : Math.round(value * 1_000) / 10;
  return {
    data: await buildFile({
      format,
      title: "Central de jurimetria",
      sheets: [
        {
          name: "Central",
          rows: [
            [
              "Grupo",
              "Decisões",
              "Decidiram o pedido",
              "Acolheram",
              "Acolhimento %",
              "Mínimo 95%",
              "Máximo 95%",
              "Confiança",
              "Valor do meio R$",
            ],
            ...rows.map((row) => [
              row.label,
              row.total,
              row.decided,
              row.won,
              whole(row.rate),
              whole(row.low),
              whole(row.high),
              row.confidence,
              row.middleCents === null ? "" : row.middleCents / 100,
            ]),
          ],
        },
      ],
    }),
    mime: FILE_MIME[format],
    name: `central-jurimetria.${format}`,
  };
}

/* ─── Gêmeos: novidade do processo refaz a análise ─── */

const CRON_META: RequestMeta = { requestId: "cron-twins", ip: null, userAgent: null };
export async function refreshTwins(deps: ToolDeps, deadlineAt: number): Promise<number> {
  if (!deps.studio) return 0;
  const { db } = deps.hub;
  const rows = await db
    .select({
      id: practiceRecords.id,
      organizationId: practiceRecords.organizationId,
      userId: practiceRecords.userId,
    })
    .from(practiceRecords)
    .innerJoin(
      organizationMembers,
      and(
        eq(organizationMembers.organizationId, practiceRecords.organizationId),
        eq(organizationMembers.userId, practiceRecords.userId),
        eq(organizationMembers.status, "active"),
      ),
    )
    .where(
      and(
        eq(practiceRecords.kind, "twin"),
        eq(practiceRecords.status, "ready"),
        lte(practiceRecords.updatedAt, new Date(Date.now() - 20 * 3_600_000)),
      ),
    )
    .orderBy(practiceRecords.updatedAt)
    .limit(20);
  let done = 0;
  for (const row of rows) {
    if (Date.now() > deadlineAt) break;
    const who: Who = {
      organizationId: row.organizationId,
      // Só o que a leitura do próprio registro confere: dono e vínculo ativo, já vistos na consulta.
      account: {
        user: { id: row.userId },
        memberships: [{ organizationId: row.organizationId, membershipStatus: "active" }],
      } as unknown as SessionAccount,
    };
    await refreshTwin(deps, who, row.id, CRON_META)
      .then(() => {
        done += 1;
      })
      .catch(() => null);
    // Sem novidade ou com erro, volta para o fim da fila.
    await db
      .update(practiceRecords)
      .set({ updatedAt: new Date() })
      .where(eq(practiceRecords.id, row.id));
  }
  return done;
}

/* ─── Administração ─── */

export async function adminStrategic(deps: ToolDeps) {
  const { db } = deps.hub;
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [settings, uses, costs, products, sources, [base]] = await Promise.all([
    strategicSettings(db),
    db
      .select({ tool: practiceRecords.mode, runs: count() })
      .from(practiceRecords)
      .where(
        and(
          sql`${practiceRecords.kind} in ('tool','sim','twin')`,
          eq(practiceRecords.status, "ready"),
          gte(practiceRecords.createdAt, since),
        ),
      )
      .groupBy(practiceRecords.mode),
    db
      .select({ feature: aiUsage.feature, micros: sum(aiUsage.estimatedCostMicros) })
      .from(aiUsage)
      .where(and(like(aiUsage.feature, `${PREPAID}strategic.%`), gte(aiUsage.recordedAt, since)))
      .groupBy(aiUsage.feature),
    loadProducts(db),
    coverage(db),
    db.select({ total: count(), read: count(publicDecisions.outcome) }).from(publicDecisions),
  ]);
  const micros = new Map(costs.map((row) => [row.feature, Number(row.micros ?? 0)]));
  return {
    base: base!,
    reading: (micros.get(`${PREPAID}strategic.read`) ?? 0) / 1e6,
    sources: Object.entries(sources).map(([key, value]) => ({ key, ...value })),
    tools: STRATEGIC_TOOLS.map((tool) => {
      const product = products.find((item) => item.key === toolSku(tool.key));
      const runs = uses.find((row) => row.tool === tool.key)?.runs ?? 0;
      const cost = (micros.get(`${PREPAID}strategic.${tool.key}`) ?? 0) / 1e6;
      const price = product
        ? (activePrice(product, "one_time") ?? activePrice(product, "monthly"))
        : null;
      return {
        key: tool.key,
        name: tool.name,
        active: !settings.off.includes(tool.key),
        economy: settings.economy.includes(tool.key),
        restricted: tool.restricted === true,
        priceCents: price,
        runs,
        cost,
        average: runs ? cost / runs : null,
        uses: tool.uses,
      };
    }),
  };
}
export async function saveAdminStrategic(deps: ToolDeps, userId: string, input: StrategicSettings) {
  const valid = (keys: string[]) => keys.filter((key) => findTool(key));
  await writeSetting(
    deps.hub.db,
    STRATEGIC_KEY,
    { off: valid(input.off), economy: valid(input.economy) },
    userId,
  );
  return adminStrategic(deps);
}
