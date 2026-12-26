/** Sistema interno da empresa: áreas, listas editáveis, integrações e números de anúncios. */
import {
  bigint,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { organizations, users } from "./identity.js";

const moment = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const person = (name: string) => uuid(name).references(() => users.id, { onDelete: "set null" });
const stamps = {
  createdAt: moment("created_at").notNull().defaultNow(),
  updatedAt: moment("updated_at").notNull().defaultNow(),
};

export type BackofficeFieldRow = {
  key: string;
  label: string;
  type: string;
  options?: string[];
  required?: boolean;
};

export type BackofficeRule = {
  id: string;
  /** Registro novo, chegada a uma etapa ou data próxima. */
  on: "created" | "stage" | "due";
  stage?: string;
  field?: string;
  days?: number;
  do: "notify" | "task";
  /** Campo "Pessoa da equipe" do registro; vazio = quem criou o registro. */
  personField?: string;
  text: string;
};

export const backofficeAreas = pgTable("backoffice_areas", {
  key: text("key").primaryKey(),
  /** Nulo = sistema interno do VerasJuris; preenchido = espaço de uma organização cliente. */
  organizationId: uuid("organization_id").references(() => organizations.id, {
    onDelete: "cascade",
  }),
  /** Bloco do menu em que a área aparece. */
  section: text("section").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  icon: text("icon").notNull().default("folder"),
  /** Tela própria de um módulo do sistema; nulo = área feita só de listas. */
  href: text("href"),
  position: integer("position").notNull().default(0),
  hidden: boolean("hidden").notNull().default(false),
  builtIn: boolean("built_in").notNull().default(false),
  /** Funções que entram, além do super administrador. Vazio = só ele. */
  roles: jsonb("roles").$type<string[]>().notNull().default([]),
  ...stamps,
});

export const backofficeLists = pgTable(
  "backoffice_lists",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    areaKey: text("area_key")
      .notNull()
      .references(() => backofficeAreas.key, { onDelete: "cascade" }),
    name: text("name").notNull(),
    fields: jsonb("fields").$type<BackofficeFieldRow[]>().notNull().default([]),
    /** Campo de escolha usado como etapa no quadro. */
    statusField: text("status_field"),
    rules: jsonb("rules").$type<BackofficeRule[]>().notNull().default([]),
    position: integer("position").notNull().default(0),
    archivedAt: moment("archived_at"),
    ...stamps,
  },
  (table) => [index("backoffice_lists_area_idx").on(table.areaKey, table.position)],
);

export const backofficeRecords = pgTable(
  "backoffice_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    listId: uuid("list_id")
      .notNull()
      .references(() => backofficeLists.id, { onDelete: "cascade" }),
    values: jsonb("values").$type<Record<string, unknown>>().notNull().default({}),
    /** Identificação na origem: a mesma linha nunca entra duas vezes. */
    externalId: text("external_id"),
    /** Último valor que veio da origem: só o que mudou lá troca o que a equipe escreveu aqui. */
    sourceValues: jsonb("source_values").$type<Record<string, unknown>>(),
    archivedAt: moment("archived_at"),
    createdByUserId: person("created_by_user_id"),
    updatedByUserId: person("updated_by_user_id"),
    ...stamps,
  },
  (table) => [
    index("backoffice_records_list_idx").on(table.listId, table.createdAt),
    uniqueIndex("backoffice_records_external_unique").on(table.listId, table.externalId),
  ],
);

/** Cada automação roda uma vez por registro e ocasião. Também é o histórico. */
export const backofficeRuleRuns = pgTable(
  "backoffice_rule_runs",
  {
    recordId: uuid("record_id")
      .notNull()
      .references(() => backofficeRecords.id, { onDelete: "cascade" }),
    ruleId: text("rule_id").notNull(),
    stamp: text("stamp").notNull(),
    listId: uuid("list_id")
      .notNull()
      .references(() => backofficeLists.id, { onDelete: "cascade" }),
    result: text("result").notNull(),
    createdAt: moment("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "backoffice_rule_runs_pk",
      columns: [table.recordId, table.ruleId, table.stamp],
    }),
    index("backoffice_rule_runs_list_idx").on(table.listId, table.createdAt),
  ],
);

export const backofficeConnections = pgTable(
  "backoffice_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    areaKey: text("area_key")
      .notNull()
      .references(() => backofficeAreas.key, { onDelete: "cascade" }),
    listId: uuid("list_id").references(() => backofficeLists.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    name: text("name").notNull(),
    /** Só o que não é segredo: número da conta, endereço, ligação dos campos. */
    config: jsonb("config").$type<Record<string, string>>().notNull().default({}),
    mapping: jsonb("mapping").$type<Record<string, string>>().notNull().default({}),
    secretReference: text("secret_reference"),
    tokenHash: text("token_hash"),
    /** active | error | paused */
    status: text("status").notNull().default("active"),
    lastSyncAt: moment("last_sync_at"),
    lastOkAt: moment("last_ok_at"),
    lastError: text("last_error"),
    createdByUserId: person("created_by_user_id"),
    ...stamps,
  },
  (table) => [
    index("backoffice_connections_area_idx").on(table.areaKey),
    index("backoffice_connections_sync_idx").on(table.status, table.lastSyncAt),
    uniqueIndex("backoffice_connections_token_unique").on(table.tokenHash),
  ],
);

export const backofficeMetrics = pgTable(
  "backoffice_metrics",
  {
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => backofficeConnections.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    campaignId: text("campaign_id").notNull(),
    campaignName: text("campaign_name").notNull(),
    currency: text("currency").notNull().default("BRL"),
    spendCents: bigint("spend_cents", { mode: "number" }).notNull().default(0),
    impressions: bigint("impressions", { mode: "number" }).notNull().default(0),
    clicks: bigint("clicks", { mode: "number" }).notNull().default(0),
    sessions: bigint("sessions", { mode: "number" }).notNull().default(0),
    conversions: doublePrecision("conversions").notNull().default(0),
    valueCents: bigint("value_cents", { mode: "number" }).notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.connectionId, table.day, table.campaignId] })],
);

/** Avisos a entregar em outro sistema; some quando entregue. */
export const backofficeOutbox = pgTable(
  "backoffice_outbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => backofficeConnections.id, { onDelete: "cascade" }),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAt: moment("next_at").notNull().defaultNow(),
    createdAt: moment("created_at").notNull().defaultNow(),
  },
  (table) => [index("backoffice_outbox_next_idx").on(table.nextAt)],
);
