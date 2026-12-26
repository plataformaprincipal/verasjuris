/** Áreas, listas e registros: tudo o que a equipe edita sem passar pelo código. */
import { randomBytes } from "node:crypto";
import type { SessionAccount } from "@verasjuris/auth";
import { recordAudit } from "@verasjuris/audit";
import {
  backofficeAreas,
  backofficeConnections,
  backofficeLists,
  backofficeRecords,
  type AppDatabase,
  type BackofficeFieldRow,
  type BackofficeRule,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import type {
  areaInputSchema,
  areaPatchSchema,
  listInputSchema,
  listPatchSchema,
  recordPatchSchema,
  recordQuerySchema,
  ruleSchema,
} from "@verasjuris/validation";
import { and, asc, count, desc, eq, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import type { RequestMeta } from "../auth/service.js";
import type { HubContext } from "../integration-hub/context.js";
import { readTable } from "../imports/parse.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { canOpen, openArea, openList, peopleOf, type Area, type List } from "./access.js";
import { connectionView } from "./connections.js";
import { ensureAreas } from "./defaults.js";
import { runRules } from "./rules.js";
import { spaceMenu } from "./spaces.js";
import { announce } from "./outbox.js";
import { plain, readValues } from "./values.js";

const PAGE = 200;
const MAX_ROWS = 20_000;

export const areaView = (area: typeof backofficeAreas.$inferSelect) => ({
  key: area.key,
  section: area.section,
  name: area.name,
  description: area.description,
  icon: area.icon,
  href: area.href,
  hidden: area.hidden,
  builtIn: area.builtIn,
  roles: area.roles,
});
const listView = (list: List) => ({
  id: list.id,
  name: list.name,
  fields: list.fields,
  statusField: list.statusField,
  rules: list.rules,
  archived: Boolean(list.archivedAt),
});
type Row = typeof backofficeRecords.$inferSelect;
const recordView = (row: Row) => ({
  id: row.id,
  values: row.values,
  external: Boolean(row.externalId),
  archived: Boolean(row.archivedAt),
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

export async function audit(
  db: AppDatabase,
  account: SessionAccount | null,
  meta: RequestMeta | null,
  action: string,
  resourceId: string,
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  organizationId: string | null = null,
): Promise<void> {
  await recordAudit(db, {
    actorUserId: account?.user.id ?? null,
    organizationId,
    action: `backoffice.${action}`,
    resourceType: "backoffice",
    resourceId,
    source: account ? "api" : "system",
    requestId: meta?.requestId,
    ip: meta?.ip,
    before,
    after,
  });
}

/* —— Áreas e menu —— */

export async function getMenu(db: AppDatabase, account: SessionAccount) {
  const platform = requirePlatformPermission(account, "platform.backoffice.read");
  await ensureAreas(db);
  const areas = await db.query.backofficeAreas.findMany({
    where: isNull(backofficeAreas.organizationId),
    orderBy: [asc(backofficeAreas.position), asc(backofficeAreas.name)],
  });
  return {
    areas: areas.filter((area) => canOpen(account, area)).map(areaView),
    canWrite: platform.permissions.includes("platform.backoffice.write"),
    canManage: platform.permissions.includes("platform.backoffice.manage"),
  };
}

export async function createArea(
  db: AppDatabase,
  account: SessionAccount,
  input: z.infer<typeof areaInputSchema>,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.backoffice.manage");
  await ensureAreas(db);
  const slug = plain(input.name).replaceAll(" ", "-").slice(0, 40) || "area";
  const [last] = await db
    .select({ position: sql<number>`coalesce(max(${backofficeAreas.position}), 0)::int` })
    .from(backofficeAreas);
  const [area] = await db
    .insert(backofficeAreas)
    .values({
      key: `${slug}-${randomBytes(3).toString("hex")}`,
      ...input,
      position: (last?.position ?? 0) + 1,
    })
    .returning();
  await audit(db, account, meta, "area_created", area!.key, null, areaView(area!));
  return { key: area!.key, ...(await getMenu(db, account)) };
}

export async function updateArea(
  db: AppDatabase,
  account: SessionAccount,
  key: string,
  input: z.infer<typeof areaPatchSchema>,
  meta: RequestMeta,
) {
  const area = await openArea(db, account, key, "manage");
  const [saved] = await db
    .update(backofficeAreas)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(backofficeAreas.key, key))
    .returning();
  await audit(
    db,
    account,
    meta,
    "area_updated",
    key,
    areaView(area),
    areaView(saved!),
    area.organizationId,
  );
  return area.organizationId ? spaceMenu(db, account, area.organizationId) : getMenu(db, account);
}

export async function orderAreas(
  db: AppDatabase,
  account: SessionAccount,
  keys: string[],
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.backoffice.manage");
  await db.transaction(async (tx) => {
    for (const [position, key] of keys.entries()) {
      await tx
        .update(backofficeAreas)
        .set({ position })
        .where(and(eq(backofficeAreas.key, key), isNull(backofficeAreas.organizationId)));
    }
  });
  await audit(db, account, meta, "menu_ordered", "menu", null, { keys });
  return getMenu(db, account);
}

export async function deleteArea(
  db: AppDatabase,
  account: SessionAccount,
  key: string,
  meta: RequestMeta,
) {
  const area = await openArea(db, account, key, "manage");
  if (area.builtIn) {
    throw new AppError("VALIDATION_ERROR", "Esta área faz parte do sistema. Você pode ocultá-la.");
  }
  await db.delete(backofficeAreas).where(eq(backofficeAreas.key, key));
  await audit(db, account, meta, "area_deleted", key, areaView(area), null, area.organizationId);
  return area.organizationId ? spaceMenu(db, account, area.organizationId) : getMenu(db, account);
}

export async function getArea(db: AppDatabase, account: SessionAccount, key: string) {
  if (account.platform) await ensureAreas(db);
  const area = await openArea(db, account, key, "read");
  const allowed = (mode: "write" | "manage") =>
    area.organizationId
      ? canOpen(account, area, mode)
      : account.platform!.permissions.includes(`platform.backoffice.${mode}`);
  const manage = allowed("manage");
  const lists = await db.query.backofficeLists.findMany({
    where: and(
      eq(backofficeLists.areaKey, key),
      manage ? undefined : isNull(backofficeLists.archivedAt),
    ),
    orderBy: [asc(backofficeLists.position), asc(backofficeLists.createdAt)],
  });
  // Integrações de fora são só do sistema interno; no espaço do cliente ficam as automações.
  const connections =
    manage && !area.organizationId
      ? await db.query.backofficeConnections.findMany({
          where: eq(backofficeConnections.areaKey, key),
          orderBy: [asc(backofficeConnections.createdAt)],
        })
      : [];
  const people = await peopleOf(db, area);
  return {
    area: areaView(area),
    lists: lists.map(listView),
    connections: connections.map(connectionView),
    people: [...people].map(([id, name]) => ({ id, name })),
    canWrite: allowed("write"),
    canManage: manage,
    canConnect: manage && !area.organizationId,
  };
}

/* —— Listas —— */

type FieldInput = z.infer<typeof listInputSchema>["fields"][number];

function buildFields(input: FieldInput[], before: BackofficeFieldRow[]): BackofficeFieldRow[] {
  const known = new Set(before.map((field) => field.key));
  const labels = new Set<string>();
  return input.map((field) => {
    const label = plain(field.label) || field.label;
    if (labels.has(label)) {
      throw new AppError("VALIDATION_ERROR", `Há dois campos com o nome ${field.label}.`);
    }
    labels.add(label);
    return {
      // A chave não muda com o nome: renomear um campo não perde o que já foi escrito.
      key: field.key && known.has(field.key) ? field.key : `c_${randomBytes(4).toString("hex")}`,
      label: field.label,
      type: field.type,
      ...(field.type === "select" ? { options: [...new Set(field.options)] } : {}),
      ...(field.required ? { required: true } : {}),
    };
  });
}

/** O campo da etapa chega pelo nome, porque um campo novo ainda não tem chave. */
function stageKey(fields: BackofficeFieldRow[], wanted: string | null | undefined): string | null {
  if (!wanted) return null;
  const field = fields.find((item) => item.key === wanted || item.label === wanted);
  return field?.type === "select" ? field.key : null;
}

export async function createList(
  db: AppDatabase,
  account: SessionAccount,
  areaKey: string,
  input: z.infer<typeof listInputSchema>,
  meta: RequestMeta,
) {
  const area = await openArea(db, account, areaKey, "manage");
  const fields = buildFields(input.fields, []);
  const [last] = await db
    .select({ position: sql<number>`coalesce(max(${backofficeLists.position}), -1)::int` })
    .from(backofficeLists)
    .where(eq(backofficeLists.areaKey, areaKey));
  const [list] = await db
    .insert(backofficeLists)
    .values({
      areaKey,
      name: input.name,
      fields,
      statusField: stageKey(fields, input.statusField),
      position: (last?.position ?? -1) + 1,
    })
    .returning();
  await audit(
    db,
    account,
    meta,
    "list_created",
    list!.id,
    null,
    listView(list!),
    area.organizationId,
  );
  return { id: list!.id, ...(await getArea(db, account, areaKey)) };
}

export async function updateList(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  input: z.infer<typeof listPatchSchema>,
  meta: RequestMeta,
) {
  const { list, area } = await openList(db, account, id, "manage");
  const fields = input.fields ? buildFields(input.fields, list.fields) : list.fields;
  for (const field of fields) {
    const old = list.fields.find((item) => item.key === field.key);
    if (!old || old.type === field.type) continue;
    const [used] = await db
      .select({ n: count() })
      .from(backofficeRecords)
      .where(
        and(eq(backofficeRecords.listId, id), sql`${backofficeRecords.values} ? ${field.key}`),
      );
    if (used?.n) {
      throw new AppError(
        "VALIDATION_ERROR",
        `${field.label} já tem dados. Crie outro campo com o tipo novo para não perder nada.`,
      );
    }
  }
  const [saved] = await db
    .update(backofficeLists)
    .set({
      name: input.name ?? list.name,
      fields,
      statusField: stageKey(
        fields,
        input.statusField === undefined ? list.statusField : input.statusField,
      ),
      ...(input.rules ? { rules: checkRules(fields, input.rules) } : {}),
      archivedAt:
        input.archived === undefined ? list.archivedAt : input.archived ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(backofficeLists.id, id))
    .returning();
  await audit(
    db,
    account,
    meta,
    "list_updated",
    id,
    listView(list),
    listView(saved!),
    area.organizationId,
  );
  return getArea(db, account, list.areaKey);
}

export async function deleteList(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  meta: RequestMeta,
) {
  const { list, area } = await openList(db, account, id, "manage");
  const [rows] = await db
    .select({ n: count() })
    .from(backofficeRecords)
    .where(eq(backofficeRecords.listId, id));
  await db.delete(backofficeLists).where(eq(backofficeLists.id, id));
  await audit(
    db,
    account,
    meta,
    "list_deleted",
    id,
    { ...listView(list), records: rows?.n ?? 0 },
    null,
    area.organizationId,
  );
  return getArea(db, account, list.areaKey);
}

/** Automação só aponta para campo e etapa que existem na lista. */
function checkRules(
  fields: BackofficeFieldRow[],
  rules: z.infer<typeof ruleSchema>[],
): BackofficeRule[] {
  const typed = (key: string | undefined, type: string) =>
    fields.find((field) => field.key === key && field.type === type);
  return rules.map((rule) => {
    const bad =
      (rule.on === "due" && !typed(rule.field, "date")) ||
      (rule.on === "stage" && !fields.some((field) => field.options?.includes(rule.stage ?? ""))) ||
      (rule.personField && !typed(rule.personField, "person"));
    if (bad) {
      throw new AppError("VALIDATION_ERROR", "A automação usa um campo que não está na lista.");
    }
    return { ...rule, id: rule.id ?? `r_${randomBytes(4).toString("hex")}` } as BackofficeRule;
  });
}

/* —— Registros —— */

export async function listRecords(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  query: z.infer<typeof recordQuerySchema>,
) {
  const { list } = await openList(db, account, id, "read");
  const stage = list.statusField;
  const base: SQL[] = [
    eq(backofficeRecords.listId, id),
    query.archived ? isNotNull(backofficeRecords.archivedAt) : isNull(backofficeRecords.archivedAt),
  ];
  if (query.q) {
    // Procura só no que foi escrito, não nos nomes internos dos campos.
    const term = `%${query.q.replace(/[\\%_]/g, "\\$&")}%`;
    base.push(
      sql`exists (select 1 from jsonb_each_text(${backofficeRecords.values}) v where v.value ilike ${term})`,
    );
  }
  const filtered = [...base];
  if (stage && query.status) {
    const value = sql`${backofficeRecords.values} ->> ${stage}`;
    filtered.push(query.status === "-" ? sql`${value} is null` : sql`${value} = ${query.status}`);
  }
  const rows = await db.query.backofficeRecords.findMany({
    where: and(...filtered),
    orderBy: [desc(backofficeRecords.createdAt), asc(backofficeRecords.id)],
    limit: PAGE,
    offset: query.offset,
  });
  const numeric = list.fields.filter((field) => field.type === "money" || field.type === "number");
  const [totals] = await db
    .select({
      n: sql<number>`count(*)::int`,
      sums: numeric.length
        ? sql<Array<string | null>>`json_build_array(${sql.join(
            numeric.map(
              (field) =>
                sql`sum(case when jsonb_typeof(${backofficeRecords.values} -> ${field.key}) = 'number' then (${backofficeRecords.values} ->> ${field.key})::numeric end)::text`,
            ),
            sql`, `,
          )})`
        : sql<Array<string | null>>`'[]'::json`,
    })
    .from(backofficeRecords)
    .where(and(...filtered));
  const stages = stage
    ? await db.execute<{ value: string | null; n: number }>(
        sql`select value, count(*)::int as n from (select ${backofficeRecords.values} ->> ${stage} as value from ${backofficeRecords} where ${and(...base)}) s group by value`,
      )
    : [];
  const stageRows = Array.isArray(stages) ? stages : (stages as { rows: typeof stages }).rows;
  return {
    items: rows.map(recordView),
    total: totals?.n ?? 0,
    pageSize: PAGE,
    sums: numeric.map((field, i) => ({
      key: field.key,
      value: Number(totals?.sums[i] ?? 0),
    })),
    stages: [...stageRows].map((row) => ({ value: row.value, count: Number(row.n) })),
  };
}

async function assertRoom(db: AppDatabase, listId: string, more: number): Promise<void> {
  const [row] = await db
    .select({ n: count() })
    .from(backofficeRecords)
    .where(eq(backofficeRecords.listId, listId));
  if ((row?.n ?? 0) + more > MAX_ROWS) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Cada lista guarda até ${MAX_ROWS.toLocaleString("pt-BR")} registros.`,
    );
  }
}

export async function createRecord(
  ctx: HubContext,
  account: SessionAccount,
  listId: string,
  input: Record<string, unknown>,
  meta: RequestMeta,
) {
  const { db } = ctx;
  const { list, area } = await openList(db, account, listId, "write");
  const values = readValues(list.fields, input, {}, { people: await peopleOf(db, area) });
  if (Object.keys(values).length === 0) {
    throw new AppError("VALIDATION_ERROR", "Preencha ao menos um campo.");
  }
  await assertRoom(db, listId, 1);
  const [row] = await db
    .insert(backofficeRecords)
    .values({ listId, values, createdByUserId: account.user.id, updatedByUserId: account.user.id })
    .returning();
  await audit(
    db,
    account,
    meta,
    "record_created",
    row!.id,
    null,
    trail(area, { listId }, values),
    area.organizationId,
  );
  await runRules(db, area, list, row!, null);
  await announce(ctx, list, "created", row!);
  return recordView(row!);
}

/** No espaço do cliente o conteúdo é sigiloso: a auditoria guarda quem e quando, não o texto. */
const trail = (area: Area, facts: Record<string, unknown>, values: Record<string, unknown>) =>
  area.organizationId ? { ...facts, fields: Object.keys(values) } : { ...facts, values };

async function openRecord(db: AppDatabase, account: SessionAccount, id: string) {
  const row = await db.query.backofficeRecords.findFirst({ where: eq(backofficeRecords.id, id) });
  if (!row) throw new AppError("NOT_FOUND", "Registro não encontrado.");
  return { row, ...(await openList(db, account, row.listId, "write")) };
}

export async function updateRecord(
  ctx: HubContext,
  account: SessionAccount,
  id: string,
  input: z.infer<typeof recordPatchSchema>,
  meta: RequestMeta,
) {
  const { db } = ctx;
  const { row, list, area } = await openRecord(db, account, id);
  const people = await peopleOf(db, area);
  // Quem saiu da equipe continua escrito nos registros antigos.
  for (const field of list.fields) {
    const value = row.values[field.key];
    if (field.type === "person" && typeof value === "string" && !people.has(value)) {
      people.set(value, "");
    }
  }
  const values = input.values
    ? readValues(list.fields, input.values, row.values, { people })
    : row.values;
  const [saved] = await db
    .update(backofficeRecords)
    .set({
      values,
      archivedAt:
        input.archived === undefined ? row.archivedAt : input.archived ? new Date() : null,
      updatedByUserId: account.user.id,
      updatedAt: new Date(),
    })
    .where(eq(backofficeRecords.id, id))
    .returning();
  await audit(
    db,
    account,
    meta,
    "record_updated",
    id,
    trail(area, { archived: Boolean(row.archivedAt) }, row.values),
    trail(area, { archived: Boolean(saved!.archivedAt) }, values),
    area.organizationId,
  );
  await runRules(db, area, list, saved!, row);
  await announce(ctx, list, saved!.archivedAt ? "archived" : "updated", saved!);
  return recordView(saved!);
}

export async function deleteRecord(
  ctx: HubContext,
  account: SessionAccount,
  id: string,
  meta: RequestMeta,
) {
  const { row, area } = await openRecord(ctx.db, account, id);
  if (!row.archivedAt)
    throw new AppError("VALIDATION_ERROR", "Arquive o registro antes de apagar.");
  await ctx.db.delete(backofficeRecords).where(eq(backofficeRecords.id, id));
  await audit(
    ctx.db,
    account,
    meta,
    "record_deleted",
    id,
    trail(area, {}, row.values),
    null,
    area.organizationId,
  );
  return { deleted: true };
}

/** Acrescenta ao campo as opções que vieram de fora, para nada chegar escondido. */
export async function growOptions(
  db: AppDatabase,
  list: List,
  extra: Map<string, Set<string>>,
): Promise<void> {
  if (extra.size === 0) return;
  const fields = list.fields.map((field) => {
    const more = extra.get(field.key);
    return more ? { ...field, options: [...new Set([...(field.options ?? []), ...more])] } : field;
  });
  if (fields.some((field) => (field.options?.length ?? 0) > 60)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Um campo de escolha receberia mais de 60 opções. Troque o tipo dele para texto.",
    );
  }
  await db.update(backofficeLists).set({ fields }).where(eq(backofficeLists.id, list.id));
}

export const optionCollector = () => {
  const extra = new Map<string, Set<string>>();
  const onOption = (key: string, option: string) =>
    void extra.set(key, (extra.get(key) ?? new Set()).add(option));
  return { extra, onOption };
};

export async function importRecords(
  db: AppDatabase,
  account: SessionAccount,
  listId: string,
  file: { filename: string; data: Buffer },
  meta: RequestMeta,
) {
  const { list, area } = await openList(db, account, listId, "write");
  const [header = [], ...body] = readTable(file).filter((row) => row.some((cell) => cell.trim()));
  const columns = header.map((name) =>
    list.fields.find((field) => plain(field.label) === plain(name)),
  );
  if (!columns.some(Boolean)) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Nenhuma coluna tem o nome de um campo. Use: ${list.fields.map((x) => x.label).join(", ")}.`,
    );
  }
  if (body.length > 5_000) {
    throw new AppError("VALIDATION_ERROR", "Envie até 5.000 linhas por vez.");
  }
  await assertRoom(db, listId, body.length);
  const people = await peopleOf(db, area);
  const { extra, onOption } = optionCollector();
  const rejected: Array<{ line: number; reason: string }> = [];
  const rows = body.flatMap((cells, i) => {
    const input = Object.fromEntries(
      columns.flatMap((field, at) => (field ? [[field.key, cells[at]?.trim() ?? ""]] : [])),
    );
    try {
      return [readValues(list.fields, input, {}, { people, loose: true, onOption })];
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      rejected.push({ line: i + 2, reason: error.message });
      return [];
    }
  });
  await db.transaction(async (tx) => {
    await growOptions(tx as unknown as AppDatabase, list, extra);
    for (let i = 0; i < rows.length; i += 500) {
      await tx.insert(backofficeRecords).values(
        rows.slice(i, i + 500).map((values) => ({
          listId,
          values,
          createdByUserId: account.user.id,
          updatedByUserId: account.user.id,
        })),
      );
    }
  });
  await audit(
    db,
    account,
    meta,
    "records_imported",
    listId,
    null,
    {
      created: rows.length,
      rejected: rejected.length,
    },
    area.organizationId,
  );
  return {
    created: rows.length,
    rejected: rejected.slice(0, 50),
    rejectedTotal: rejected.length,
    ignored: header.filter((name, i) => name.trim() && !columns[i]),
  };
}

export async function exportRecords(
  db: AppDatabase,
  account: SessionAccount,
  listId: string,
  meta: RequestMeta,
) {
  const { list, area } = await openList(db, account, listId, "read");
  const rows = await db.query.backofficeRecords.findMany({
    where: and(eq(backofficeRecords.listId, listId), isNull(backofficeRecords.archivedAt)),
    orderBy: [desc(backofficeRecords.createdAt)],
    limit: MAX_ROWS,
  });
  const people = await peopleOf(db, area);
  const cell = (field: BackofficeFieldRow, value: unknown): string => {
    if (value === undefined || value === null) return "";
    if (field.type === "money") return (Number(value) / 100).toFixed(2).replace(".", ",");
    if (field.type === "number") return String(value).replace(".", ",");
    if (field.type === "checkbox") return value ? "Sim" : "Não";
    if (field.type === "person") return people.get(String(value)) ?? "";
    if (field.type === "date") return String(value).split("-").reverse().join("/");
    // Texto que começa com = + - @ viraria fórmula ao abrir na planilha.
    return String(value).replace(/^(?=[=+\-@\t\r])/, "'");
  };
  const quote = (text: string) =>
    /[";\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  const lines = [
    list.fields.map((field) => quote(field.label)),
    ...rows.map((row) => list.fields.map((field) => quote(cell(field, row.values[field.key])))),
  ];
  await audit(
    db,
    account,
    meta,
    "records_exported",
    listId,
    null,
    { rows: rows.length },
    area.organizationId,
  );
  return {
    filename: `${plain(list.name).replaceAll(" ", "-") || "lista"}.csv`,
    // O sinal no começo faz o Excel ler os acentos.
    body: `\uFEFF${lines.map((line) => line.join(";")).join("\r\n")}`,
  };
}
