/** Automações das listas: rodam de verdade, uma vez por registro e ocasião, com histórico. */
import {
  backofficeAreas,
  backofficeLists,
  backofficeRecords,
  backofficeRuleRuns,
  organizationMembers,
  tasks,
  type AppDatabase,
  type BackofficeRule,
} from "@verasjuris/database";
import { and, eq, isNull, sql } from "drizzle-orm";
import { notifyUser } from "../inbox/service.js";
import type { Area, List } from "./access.js";

type Row = typeof backofficeRecords.$inferSelect;
const DAY = 86_400_000;

/** Hoje no horário de Brasília, como as pessoas escrevem as datas. */
export const today = (now = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);

async function fire(
  db: AppDatabase,
  area: Area,
  list: List,
  row: Row,
  rule: BackofficeRule,
  stamp: string,
  dueAt: Date | null,
): Promise<boolean> {
  const [mine] = await db
    .insert(backofficeRuleRuns)
    .values({ recordId: row.id, ruleId: rule.id, stamp, listId: list.id, result: "running" })
    .onConflictDoNothing()
    .returning();
  if (!mine) return false;
  const chosen = rule.personField ? row.values[rule.personField] : null;
  const userId = typeof chosen === "string" && chosen ? chosen : row.createdByUserId;
  const name = String(row.values[list.fields[0]?.key ?? ""] ?? "").slice(0, 120);
  const text = [rule.text, name].filter(Boolean).join(": ");
  let result = "Sem pessoa para avisar";
  if (userId && rule.do === "notify") {
    await notifyUser(db, userId, {
      title: list.name,
      message: text,
      resourceType: area.organizationId ? "space" : "backoffice_area",
      resourceId: null,
    });
    result = "Aviso enviado";
  } else if (area.organizationId && rule.do === "task") {
    const member = userId
      ? await db.query.organizationMembers.findFirst({
          where: and(
            eq(organizationMembers.organizationId, area.organizationId),
            eq(organizationMembers.userId, userId),
            eq(organizationMembers.status, "active"),
          ),
        })
      : null;
    await db.insert(tasks).values({
      organizationId: area.organizationId,
      title: text.slice(0, 200),
      description: `Criada pela automação da lista ${list.name}.`,
      dueAt,
      responsibleMembershipId: member?.id ?? null,
      createdByMembershipId: member?.id ?? null,
    });
    result = "Tarefa criada";
  }
  await db
    .update(backofficeRuleRuns)
    .set({ result })
    .where(
      and(
        eq(backofficeRuleRuns.recordId, row.id),
        eq(backofficeRuleRuns.ruleId, rule.id),
        eq(backofficeRuleRuns.stamp, stamp),
      ),
    );
  return true;
}

/** Depois de salvar um registro. Falha na automação não desfaz o que a pessoa escreveu. */
export async function runRules(
  db: AppDatabase,
  area: Area,
  list: List,
  row: Row,
  before: Row | null,
): Promise<void> {
  if (row.archivedAt) return;
  for (const rule of list.rules) {
    const stage = list.statusField ? row.values[list.statusField] : null;
    const old = before && list.statusField ? before.values[list.statusField] : null;
    const hit =
      (rule.on === "created" && !before) ||
      (rule.on === "stage" && stage === rule.stage && old !== rule.stage);
    if (!hit) continue;
    const stamp =
      rule.on === "created" ? "created" : `${rule.stage}:${row.updatedAt.toISOString()}`;
    await fire(db, area, list, row, rule, stamp, null).catch((error: unknown) =>
      console.error("automação da lista falhou", rule.id, error),
    );
  }
}

/** Rotina: datas que chegam em N dias. */
export async function runDueRules(db: AppDatabase, now = new Date()): Promise<number> {
  const lists = await db
    .select({ area: backofficeAreas, list: backofficeLists })
    .from(backofficeLists)
    .innerJoin(backofficeAreas, eq(backofficeAreas.key, backofficeLists.areaKey))
    .where(
      and(
        isNull(backofficeLists.archivedAt),
        sql`${backofficeLists.rules} @> '[{"on":"due"}]'::jsonb`,
      ),
    );
  let fired = 0;
  for (const { area, list } of lists) {
    for (const rule of list.rules.filter((item) => item.on === "due" && item.field)) {
      const from = today(now);
      const until = today(new Date(now.getTime() + (rule.days ?? 0) * DAY));
      const value = sql`${backofficeRecords.values} ->> ${rule.field}`;
      const rows = await db.query.backofficeRecords.findMany({
        where: and(
          eq(backofficeRecords.listId, list.id),
          isNull(backofficeRecords.archivedAt),
          sql`${value} between ${from} and ${until}`,
          sql`not exists (select 1 from ${backofficeRuleRuns} r where r.record_id = ${backofficeRecords.id} and r.rule_id = ${rule.id} and r.stamp = ${value})`,
        ),
        limit: 500,
      });
      for (const row of rows) {
        const day = String(row.values[rule.field!]);
        if (await fire(db, area, list, row, rule, day, new Date(`${day}T21:00:00.000Z`))) {
          fired += 1;
        }
      }
    }
  }
  return fired;
}
