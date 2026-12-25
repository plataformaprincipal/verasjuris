/** Serviços contratados, importação de dados, uso da API, login corporativo e ambientes dedicados. */
import {
  boolean,
  date,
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
import { commerceOrders } from "./commerce.js";
import { organizations, users } from "./identity.js";
import { chatThreads } from "./inbox.js";
import { publicApiWebhookEndpoints } from "./integrations.js";
import { apiClients } from "./monetization.js";

const moment = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const id = () => uuid("id").primaryKey().defaultRandom();
const organization = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });
const person = (name: string) => uuid(name).references(() => users.id, { onDelete: "set null" });
const stamps = {
  createdAt: moment("created_at").notNull().defaultNow(),
  updatedAt: moment("updated_at").notNull().defaultNow(),
};

export type ServiceStep = { key: string; label: string; doneAt: string | null };

/** Trabalho feito por gente: nasce do pagamento e termina com o aceite do cliente. */
export const serviceJobs = pgTable(
  "service_jobs",
  {
    id: id(),
    organizationId: organization(),
    orderId: uuid("order_id").references(() => commerceOrders.id, { onDelete: "set null" }),
    buyerUserId: person("buyer_user_id"),
    skuCode: text("sku_code").notNull(),
    title: text("title").notNull(),
    /** open | delivered | accepted | cancelled */
    status: text("status").notNull().default("open"),
    steps: jsonb("steps").$type<ServiceStep[]>().notNull().default([]),
    /** Encontros incluídos na compra. */
    sessionsIncluded: integer("sessions_included").notNull().default(0),
    assignedToUserId: person("assigned_to_user_id"),
    threadId: uuid("thread_id").references(() => chatThreads.id, { onDelete: "set null" }),
    dueAt: moment("due_at"),
    deliveryNote: text("delivery_note"),
    startedAt: moment("started_at"),
    deliveredAt: moment("delivered_at"),
    acceptedAt: moment("accepted_at"),
    ...stamps,
  },
  (table) => [
    index("service_jobs_org_idx").on(table.organizationId, table.status),
    index("service_jobs_status_idx").on(table.status, table.createdAt),
    uniqueIndex("service_jobs_order_sku_unique").on(table.orderId, table.skuCode),
  ],
);

export const serviceSessions = pgTable(
  "service_sessions",
  {
    id: id(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => serviceJobs.id, { onDelete: "cascade" }),
    /** requested | confirmed | done | cancelled */
    status: text("status").notNull().default("requested"),
    /** Horários que o cliente sugeriu. */
    options: jsonb("options").$type<string[]>().notNull().default([]),
    note: text("note"),
    startsAt: moment("starts_at"),
    durationMinutes: integer("duration_minutes").notNull().default(60),
    meetingUrl: text("meeting_url"),
    ...stamps,
  },
  (table) => [index("service_sessions_job_idx").on(table.jobId)],
);

export type ImportRow = Record<string, string>;

/** Planilha importada. As linhas ficam só até confirmar; depois resta a lista do que foi criado. */
export const dataImports = pgTable(
  "data_imports",
  {
    id: id(),
    organizationId: organization(),
    jobId: uuid("job_id").references(() => serviceJobs.id, { onDelete: "set null" }),
    createdByUserId: person("created_by_user_id"),
    kind: text("kind").notNull(),
    fileName: text("file_name").notNull(),
    /** preview | done | undone */
    status: text("status").notNull().default("preview"),
    rows: jsonb("rows").$type<ImportRow[]>().notNull().default([]),
    problems: jsonb("problems")
      .$type<Array<{ line: number; message: string }>>()
      .notNull()
      .default([]),
    createdIds: jsonb("created_ids")
      .$type<Array<{ table: string; id: string }>>()
      .notNull()
      .default([]),
    total: integer("total").notNull().default(0),
    finishedAt: moment("finished_at"),
    ...stamps,
  },
  (table) => [index("data_imports_org_idx").on(table.organizationId, table.createdAt)],
);

export const apiUsageDaily = pgTable(
  "api_usage_daily",
  {
    apiClientId: uuid("api_client_id")
      .notNull()
      .references(() => apiClients.id, { onDelete: "cascade" }),
    organizationId: organization(),
    day: date("day").notNull(),
    calls: integer("calls").notNull().default(0),
  },
  (table) => [
    primaryKey({ name: "api_usage_daily_pk", columns: [table.apiClientId, table.day] }),
    index("api_usage_daily_org_idx").on(table.organizationId, table.day),
  ],
);

export const apiWebhookDeliveries = pgTable(
  "api_webhook_deliveries",
  {
    id: id(),
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => publicApiWebhookEndpoints.id, { onDelete: "cascade" }),
    /** Evento de auditoria que deu origem ao aviso: garante um só envio por fato. */
    sourceId: uuid("source_id").notNull(),
    event: text("event").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    /** pending | sent | failed */
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: moment("next_attempt_at").notNull().defaultNow(),
    responseStatus: integer("response_status"),
    createdAt: moment("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("api_webhook_deliveries_unique").on(table.endpointId, table.sourceId),
    index("api_webhook_deliveries_due_idx").on(table.status, table.nextAttemptAt),
  ],
);

/** Domínio de e-mail da empresa, provado por registro TXT no DNS. */
export const organizationDomains = pgTable(
  "organization_domains",
  {
    id: id(),
    organizationId: organization(),
    domain: text("domain").notNull(),
    token: text("token").notNull(),
    verifiedAt: moment("verified_at"),
    ...stamps,
  },
  (table) => [
    uniqueIndex("organization_domains_org_domain_unique").on(table.organizationId, table.domain),
    index("organization_domains_domain_idx").on(table.domain),
  ],
);

/** Quem é a pessoa no provedor de login da empresa. */
export const externalIdentities = pgTable(
  "external_identities",
  {
    id: id(),
    organizationId: organization(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** oidc | scim */
    source: text("source").notNull(),
    subject: text("subject").notNull(),
    ...stamps,
  },
  (table) => [
    uniqueIndex("external_identities_subject_unique").on(
      table.organizationId,
      table.source,
      table.subject,
    ),
    index("external_identities_user_idx").on(table.userId),
  ],
);

export const ssoLoginStates = pgTable("sso_login_states", {
  id: id(),
  organizationId: organization(),
  stateHash: text("state_hash").notNull().unique(),
  /** Prende a volta ao mesmo navegador que saiu. */
  browserHash: text("browser_hash").notNull(),
  nonce: text("nonce").notNull(),
  codeVerifier: text("code_verifier").notNull(),
  redirectUri: text("redirect_uri").notNull(),
  expiresAt: moment("expires_at").notNull(),
  usedAt: moment("used_at"),
});

export const scimTokens = pgTable(
  "scim_tokens",
  {
    id: id(),
    organizationId: organization(),
    tokenHash: text("token_hash").notNull().unique(),
    lastUsedAt: moment("last_used_at"),
    revokedAt: moment("revoked_at"),
    createdAt: moment("created_at").notNull().defaultNow(),
  },
  (table) => [index("scim_tokens_org_idx").on(table.organizationId)],
);

/** Instalação separada de um cliente. O sistema só acompanha; os dados ficam lá. */
export const dedicatedEnvironments = pgTable(
  "dedicated_environments",
  {
    id: id(),
    organizationId: organization(),
    url: text("url").notNull(),
    region: text("region"),
    /** pending | online | offline */
    status: text("status").notNull().default("pending"),
    active: boolean("active").notNull().default(true),
    lastCheckAt: moment("last_check_at"),
    lastOnlineAt: moment("last_online_at"),
    lastError: text("last_error"),
    ...stamps,
  },
  (table) => [
    uniqueIndex("dedicated_environments_org_url_unique").on(table.organizationId, table.url),
  ],
);
