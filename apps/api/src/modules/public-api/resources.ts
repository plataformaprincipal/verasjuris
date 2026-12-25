/** O que a API entrega. Só campos escolhidos: nada interno e nada de outra organização. */
import {
  crmClients,
  deadlines,
  documents,
  judicialProcesses,
  legalMatters,
  tasks,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import type { ApiScope } from "@verasjuris/validation";
import { and, asc, eq, gt, gte, or, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

type Field = { type: "string" | "uuid" | "datetime"; about: string };
type Resource = {
  scope: ApiScope;
  summary: string;
  table: PgTable;
  /** Colunas usadas para ordenar e isolar. */
  // biome-ignore lint/suspicious/noExplicitAny: cada recurso é uma tabela diferente.
  key: any;
  // biome-ignore lint/suspicious/noExplicitAny: seleção de colunas de tabelas diferentes.
  select: Record<string, any>;
  fields: Record<string, Field>;
};
const text = (about: string): Field => ({ type: "string", about });
const ref = (about: string): Field => ({ type: "uuid", about });
const when = (about: string): Field => ({ type: "datetime", about });
const common = {
  id: ref("Identificador"),
  createdAt: when("Criação"),
  updatedAt: when("Última alteração"),
};
const base = <T extends { id: unknown; createdAt: unknown; updatedAt: unknown }>(table: T) => ({
  id: table.id,
  createdAt: table.createdAt,
  updatedAt: table.updatedAt,
});

export const RESOURCES: Record<string, Resource> = {
  clients: {
    scope: "clients.read",
    summary: "Clientes",
    table: crmClients,
    key: crmClients,
    select: {
      ...base(crmClients),
      type: crmClients.personType,
      status: crmClients.status,
      name: sql<string>`coalesce(${crmClients.fullName}, ${crmClients.legalName})`,
      email: crmClients.email,
      phone: crmClients.phone,
    },
    fields: {
      ...common,
      type: text("person ou organization"),
      status: text("Situação"),
      name: text("Nome ou razão social"),
      email: text("E-mail"),
      phone: text("Telefone"),
    },
  },
  matters: {
    scope: "matters.read",
    summary: "Casos",
    table: legalMatters,
    key: legalMatters,
    select: {
      ...base(legalMatters),
      reference: legalMatters.internalReference,
      title: legalMatters.title,
      status: legalMatters.status,
      priority: legalMatters.priority,
      clientId: legalMatters.clientId,
      openedAt: legalMatters.openedAt,
      closedAt: legalMatters.closedAt,
    },
    fields: {
      ...common,
      reference: text("Número interno"),
      title: text("Título"),
      status: text("Situação"),
      priority: text("Prioridade"),
      clientId: ref("Cliente"),
      openedAt: when("Abertura"),
      closedAt: when("Encerramento"),
    },
  },
  processes: {
    scope: "processes.read",
    summary: "Processos judiciais. Processos em segredo de justiça não aparecem.",
    table: judicialProcesses,
    key: judicialProcesses,
    select: {
      ...base(judicialProcesses),
      number: judicialProcesses.cnjNumber,
      status: judicialProcesses.status,
      matterId: judicialProcesses.legalMatterId,
      court: judicialProcesses.courtUnitText,
      lastMovementAt: judicialProcesses.lastMovementAt,
    },
    fields: {
      ...common,
      number: text("Número CNJ"),
      status: text("Situação"),
      matterId: ref("Caso"),
      court: text("Vara"),
      lastMovementAt: when("Última movimentação"),
    },
  },
  documents: {
    scope: "documents.read",
    summary: "Lista de documentos, sem o conteúdo. Documentos sigilosos não aparecem.",
    table: documents,
    key: documents,
    select: {
      ...base(documents),
      title: documents.title,
      kind: documents.documentKind,
      status: documents.status,
      ownerType: documents.ownerType,
      ownerId: documents.ownerId,
    },
    fields: {
      ...common,
      title: text("Título"),
      kind: text("Tipo"),
      status: text("Situação"),
      ownerType: text("A que está ligado"),
      ownerId: ref("Item a que está ligado"),
    },
  },
  deadlines: {
    scope: "deadlines.read",
    summary: "Prazos",
    table: deadlines,
    key: deadlines,
    select: {
      ...base(deadlines),
      title: deadlines.title,
      status: deadlines.status,
      dueAt:
        sql<Date | null>`coalesce(${deadlines.confirmedDueAt}, ${deadlines.calculatedDueAt})`.mapWith(
          deadlines.confirmedDueAt,
        ),
      confirmedAt: deadlines.confirmedAt,
      matterId: deadlines.legalMatterId,
      processId: deadlines.judicialProcessId,
    },
    fields: {
      ...common,
      title: text("Título"),
      status: text("Situação. Só confirmed foi conferido por um responsável."),
      dueAt: when("Vencimento"),
      confirmedAt: when("Quando foi confirmado"),
      matterId: ref("Caso"),
      processId: ref("Processo"),
    },
  },
  tasks: {
    scope: "tasks.read",
    summary: "Tarefas",
    table: tasks,
    key: tasks,
    select: {
      ...base(tasks),
      title: tasks.title,
      status: tasks.status,
      priority: tasks.priority,
      dueAt: tasks.dueAt,
      completedAt: tasks.completedAt,
      matterId: tasks.legalMatterId,
      processId: tasks.judicialProcessId,
    },
    fields: {
      ...common,
      title: text("Título"),
      status: text("Situação"),
      priority: text("Prioridade"),
      dueAt: when("Vencimento"),
      completedAt: when("Conclusão"),
      matterId: ref("Caso"),
      processId: ref("Processo"),
    },
  },
};

const visible = (name: string) =>
  name === "processes"
    ? eq(judicialProcesses.confidentialityLevel, "public")
    : name === "documents"
      ? eq(documents.confidentialityLevel, "normal")
      : undefined;

/** Cursor opaco: data da última alteração e id, para não pular nem repetir linhas. */
const encode = (row: { updatedAt: Date; id: string }) =>
  Buffer.from(`${row.updatedAt.toISOString()}|${row.id}`).toString("base64url");
function decode(cursor: string) {
  const [at = "", id = ""] = Buffer.from(cursor, "base64url").toString().split("|");
  if (Number.isNaN(Date.parse(at)) || !/^[0-9a-f-]{36}$/.test(id)) {
    throw new AppError("VALIDATION_ERROR", "O cursor não é válido.");
  }
  return { at: new Date(at), id };
}

export async function listResource(
  db: AppDatabase,
  organizationId: string,
  name: string,
  query: { limit: number; cursor?: string; updatedSince?: string },
) {
  const { table, key, select } = RESOURCES[name]!;
  const after = query.cursor ? decode(query.cursor) : null;
  // O banco guarda microssegundos e o cursor, milissegundos: compara na mesma precisão.
  const updated = sql`date_trunc('milliseconds', ${key.updatedAt})`;
  const rows = (await db
    .select(select)
    .from(table)
    .where(
      and(
        eq(key.organizationId, organizationId),
        visible(name),
        query.updatedSince ? gte(key.updatedAt, new Date(query.updatedSince)) : undefined,
        after
          ? or(
              gt(updated, after.at.toISOString()),
              and(eq(updated, after.at.toISOString()), gt(key.id, after.id)),
            )
          : undefined,
      ),
    )
    .orderBy(asc(updated), asc(key.id))
    .limit(query.limit + 1)) as Array<{ id: string; updatedAt: Date }>;
  const items = rows.slice(0, query.limit);
  return { items, nextCursor: rows.length > query.limit ? encode(items.at(-1)!) : null };
}

export async function getResource(
  db: AppDatabase,
  organizationId: string,
  name: string,
  id: string,
) {
  const { table, key, select } = RESOURCES[name]!;
  const [row] = await db
    .select(select)
    .from(table)
    .where(and(eq(key.organizationId, organizationId), eq(key.id, id), visible(name)));
  if (!row) throw new AppError("NOT_FOUND", "Não encontramos este item.");
  return row;
}

/** Manual em OpenAPI, gerado do mesmo lugar que responde: não tem como ficar diferente. */
export function openApi(origin: string) {
  const error = { description: "Erro, com código e mensagem", content: { "application/json": {} } };
  const errors = { "401": error, "402": error, "403": error, "429": error };
  return {
    openapi: "3.0.3",
    info: {
      title: "API VerasJuris",
      version: "1.1.0",
      description:
        "Leitura dos dados da sua organização. Crie a chave em Painel, API. Envie Authorization: Bearer SUA_CHAVE.",
    },
    servers: [{ url: `${origin}/api/v1/public` }],
    components: {
      securitySchemes: { chave: { type: "http", scheme: "bearer" } },
      schemas: Object.fromEntries(
        Object.entries(RESOURCES).map(([name, { fields }]) => [
          name,
          {
            type: "object",
            properties: Object.fromEntries(
              Object.entries(fields).map(([key, field]) => [
                key,
                {
                  type: "string",
                  nullable: true,
                  description: field.about,
                  ...(field.type === "string"
                    ? {}
                    : { format: field.type === "uuid" ? "uuid" : "date-time" }),
                },
              ]),
            ),
          },
        ]),
      ),
    },
    security: [{ chave: [] }],
    paths: {
      ...Object.fromEntries(
        Object.entries(RESOURCES).flatMap(([name, { summary, scope }]) => {
          const schema = { $ref: `#/components/schemas/${name}` };
          return [
            [
              `/${name}`,
              {
                get: {
                  summary,
                  description: `Permissão: ${scope}`,
                  parameters: [
                    {
                      name: "limit",
                      in: "query",
                      schema: { type: "integer", minimum: 1, maximum: 100, default: 50 },
                    },
                    {
                      name: "cursor",
                      in: "query",
                      schema: { type: "string" },
                      description: "Valor de nextCursor da página anterior",
                    },
                    {
                      name: "updatedSince",
                      in: "query",
                      schema: { type: "string", format: "date-time" },
                    },
                  ],
                  responses: {
                    "200": {
                      description: "Página de resultados",
                      content: {
                        "application/json": {
                          schema: {
                            type: "object",
                            properties: {
                              items: { type: "array", items: schema },
                              nextCursor: { type: "string", nullable: true },
                            },
                          },
                        },
                      },
                    },
                    ...errors,
                  },
                },
              },
            ],
            [
              `/${name}/{id}`,
              {
                get: {
                  summary: `${summary.split(".")[0]}: um item`,
                  parameters: [
                    {
                      name: "id",
                      in: "path",
                      required: true,
                      schema: { type: "string", format: "uuid" },
                    },
                  ],
                  responses: {
                    "200": { description: "Item", content: { "application/json": { schema } } },
                    "404": error,
                    ...errors,
                  },
                },
              },
            ],
          ];
        }),
      ),
      "/usage": {
        get: {
          summary: "Quanto da cota do mês já foi usado",
          responses: { "200": { description: "Uso" }, "401": error },
        },
      },
    },
  };
}
