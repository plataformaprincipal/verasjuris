/**
 * Central Universal de Integrações: conectores declarativos, credenciais
 * cifradas, solicitações personalizadas, execuções e webhooks de entrada.
 */
import type {
  IntegrationAuthConfig,
  IntegrationOperation,
  IntegrationCategory,
  IntegrationModule,
  IntegrationProtocol,
  IntegrationCredentialScope,
  IntegrationFilingKind,
  IntegrationFilingStatus,
} from "@verasjuris/types";
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { documents } from "./documents.js";
import { organizations, users } from "./identity.js";

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const timestamps = {
  createdAt: instant("created_at").notNull().defaultNow(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
};

export const hubAccessModeEnum = pgEnum("hub_access_mode", [
  "public_api",
  "contracted_api",
  "accreditation",
  "document_import",
  "external_redirect",
]);

export const hubConnectorStatusEnum = pgEnum("hub_connector_status", [
  "structured",
  "configured",
  "homologated",
  "operational",
  "unavailable",
]);

export const hubRequestStatusEnum = pgEnum("hub_request_status", [
  "submitted",
  "in_review",
  "needs_info",
  "approved",
  "rejected",
  "available",
  "cancelled",
]);

export const hubExecutionStatusEnum = pgEnum("hub_execution_status", [
  "running",
  "succeeded",
  "failed",
  "cached",
  "uncertain",
]);

export const hubConnectors = pgTable(
  "hub_connectors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    /** Null = visível a todos; preenchido = conector privado da organização. */
    ownerOrganizationId: uuid("owner_organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    source: text("source").$type<"catalog" | "custom">().notNull().default("custom"),
    name: text("name").notNull(),
    category: text("category").$type<IntegrationCategory>().notNull(),
    modules: jsonb("modules").$type<IntegrationModule[]>().notNull().default([]),
    purpose: text("purpose").notNull(),
    accessMode: hubAccessModeEnum("access_mode").notNull(),
    protocol: text("protocol").$type<IntegrationProtocol>().notNull().default("none"),
    status: hubConnectorStatusEnum("status").notNull().default("structured"),
    officialUrl: text("official_url"),
    docsUrl: text("docs_url"),
    baseUrl: text("base_url"),
    nativePath: text("native_path"),
    auth: jsonb("auth").$type<IntegrationAuthConfig>().notNull(),
    credentialScope: text("credential_scope")
      .$type<IntegrationCredentialScope>()
      .notNull()
      .default("none"),
    operations: jsonb("operations").$type<IntegrationOperation[]>().notNull().default([]),
    limitations: text("limitations"),
    creditsPerCall: integer("credits_per_call").notNull().default(0),
    costCents: integer("cost_cents").notNull().default(0),
    priceCents: integer("price_cents").notNull().default(0),
    cacheTtlSeconds: integer("cache_ttl_seconds").notNull().default(0),
    timeoutMs: integer("timeout_ms").notNull().default(15_000),
    monthlyLimitOrg: integer("monthly_limit_org"),
    monthlyLimitUser: integer("monthly_limit_user"),
    /** Chave do plano → chamadas por mês. */
    planLimits: jsonb("plan_limits").$type<Record<string, number>>().notNull().default({}),
    /**
     * Operação → data do último teste real aprovado desde a última mudança técnica.
     * Sem registro aqui, a operação não é liberada aos usuários.
     */
    operationTests: jsonb("operation_tests").$type<Record<string, string>>().notNull().default({}),
    homologatedAt: instant("homologated_at"),
    homologatedByUserId: uuid("homologated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    statusNotes: text("status_notes"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("hub_connectors_key_unique").on(table.key),
    index("hub_connectors_owner_idx").on(table.ownerOrganizationId),
    index("hub_connectors_status_idx").on(table.status),
  ],
);

export const hubConnections = pgTable(
  "hub_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectorId: uuid("connector_id")
      .notNull()
      .references(() => hubConnectors.id, { onDelete: "cascade" }),
    /** Null = credencial da plataforma. */
    organizationId: uuid("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    /** Credenciais cifradas (AES-256-GCM/KMS). Nunca em texto claro. */
    secretReference: text("secret_reference").notNull(),
    /** Só os nomes dos campos preenchidos, para exibição. */
    filledFields: jsonb("filled_fields").$type<string[]>().notNull().default([]),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    lastUsedAt: instant("last_used_at"),
    /** Só "active" libera o uso: a conexão passou num teste de leitura real. */
    status: text("status").$type<"pending" | "active" | "failed">().notNull().default("pending"),
    /** Conta conectada, para a pessoa reconhecer (ex.: e-mail ou login mascarado). */
    accountLabel: text("account_label"),
    lastTestedAt: instant("last_tested_at"),
    lastTestMessage: text("last_test_message"),
    /** Null = todos com permissão de usar integrações. */
    allowedUserIds: jsonb("allowed_user_ids").$type<string[]>(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("hub_connections_org_unique")
      .on(table.connectorId, table.organizationId)
      .where(sql`${table.organizationId} is not null`),
    uniqueIndex("hub_connections_platform_unique")
      .on(table.connectorId)
      .where(sql`${table.organizationId} is null`),
  ],
);

/** Certificados A1. O arquivo e a senha ficam juntos, cifrados; aqui só o que identifica. */
export const hubCertificates = pgTable(
  "hub_certificates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Só quem guardou usa, salvo quem ele autorizar. */
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    holderName: text("holder_name").notNull(),
    /** CPF ou CNPJ do titular, mascarado. */
    holderDocument: text("holder_document"),
    issuer: text("issuer").notNull(),
    serialNumber: text("serial_number").notNull(),
    validTo: instant("valid_to").notNull(),
    secretReference: text("secret_reference").notNull(),
    allowedUserIds: jsonb("allowed_user_ids").$type<string[]>().notNull().default([]),
    lastUsedAt: instant("last_used_at"),
    /** Menor aviso de vencimento já enviado, em dias. */
    expiryNoticeDays: integer("expiry_notice_days"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("hub_certificates_serial_unique").on(
      table.organizationId,
      table.ownerUserId,
      table.serialNumber,
    ),
    index("hub_certificates_valid_to_idx").on(table.validTo),
  ],
);

export const hubRequests = pgTable(
  "hub_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    requestedByUserId: uuid("requested_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    systemName: text("system_name").notNull(),
    purpose: text("purpose").notNull(),
    protocol: text("protocol").notNull(),
    baseUrl: text("base_url"),
    docsUrl: text("docs_url"),
    authDescription: text("auth_description"),
    desiredOperations: text("desired_operations"),
    handlesPersonalData: boolean("handles_personal_data").notNull(),
    expectedMonthlyCalls: integer("expected_monthly_calls"),
    status: hubRequestStatusEnum("status").notNull().default("submitted"),
    dueAt: instant("due_at").notNull(),
    technicalOk: boolean("technical_ok").notNull().default(false),
    securityOk: boolean("security_ok").notNull().default(false),
    history: jsonb("history")
      .$type<Array<{ at: string; by: "admin" | "user"; event: string; notes: string }>>()
      .notNull()
      .default([]),
    decidedAt: instant("decided_at"),
    decidedByUserId: uuid("decided_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    connectorId: uuid("connector_id").references(() => hubConnectors.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (table) => [
    index("hub_requests_org_idx").on(table.organizationId),
    index("hub_requests_status_due_idx").on(table.status, table.dueAt),
  ],
);

export const hubExecutions = pgTable(
  "hub_executions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectorId: uuid("connector_id")
      .notNull()
      .references(() => hubConnectors.id, { onDelete: "cascade" }),
    /** Null = teste do Admin. */
    organizationId: uuid("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    operationKey: text("operation_key").notNull(),
    mode: text("mode").$type<"live" | "test">().notNull().default("live"),
    mutating: boolean("mutating").notNull().default(false),
    status: hubExecutionStatusEnum("status").notNull().default("running"),
    /** HMAC dos parâmetros: identifica repetição sem expor o conteúdo. */
    requestHash: text("request_hash").notNull(),
    idempotencyKey: text("idempotency_key"),
    /** Presente só enquanto roda: impede duas chamadas iguais ao mesmo tempo. */
    lockKey: text("lock_key"),
    httpStatus: integer("http_status"),
    latencyMs: integer("latency_ms"),
    errorCode: text("error_code"),
    message: text("message"),
    credits: integer("credits").notNull().default(0),
    costCents: integer("cost_cents").notNull().default(0),
    priceCents: integer("price_cents").notNull().default(0),
    /** Resultado resumido e cifrado (ex.: número do protocolo). */
    outputReference: text("output_reference"),
    startedAt: instant("started_at").notNull().defaultNow(),
    finishedAt: instant("finished_at"),
  },
  (table) => [
    uniqueIndex("hub_executions_lock_unique").on(table.lockKey),
    uniqueIndex("hub_executions_idempotency_unique").on(
      table.organizationId,
      table.connectorId,
      table.idempotencyKey,
    ),
    index("hub_executions_org_started_idx").on(table.organizationId, table.startedAt),
    index("hub_executions_connector_started_idx").on(table.connectorId, table.startedAt),
  ],
);

export const hubResponseCache = pgTable(
  "hub_response_cache",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectorId: uuid("connector_id")
      .notNull()
      .references(() => hubConnectors.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    requestHash: text("request_hash").notNull(),
    payloadReference: text("payload_reference").notNull(),
    fetchedAt: instant("fetched_at").notNull().defaultNow(),
    expiresAt: instant("expires_at").notNull(),
  },
  (table) => [
    uniqueIndex("hub_response_cache_unique").on(
      table.organizationId,
      table.connectorId,
      table.requestHash,
    ),
    index("hub_response_cache_expires_idx").on(table.expiresAt),
  ],
);

export const hubWebhooks = pgTable(
  "hub_webhooks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectorId: uuid("connector_id")
      .notNull()
      .references(() => hubConnectors.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    signatureHeader: text("signature_header"),
    secretReference: text("secret_reference"),
    active: boolean("active").notNull().default(true),
    lastReceivedAt: instant("last_received_at"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("hub_webhooks_token_unique").on(table.tokenHash),
    index("hub_webhooks_org_idx").on(table.organizationId),
  ],
);

export const hubWebhookEvents = pgTable(
  "hub_webhook_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    webhookId: uuid("webhook_id")
      .notNull()
      .references(() => hubWebhooks.id, { onDelete: "cascade" }),
    payloadHash: text("payload_hash").notNull(),
    payloadReference: text("payload_reference").notNull(),
    receivedAt: instant("received_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("hub_webhook_events_unique").on(table.webhookId, table.payloadHash),
    index("hub_webhook_events_received_idx").on(table.receivedAt),
  ],
);

/** Protocolos eletrônicos. Conteúdo, recibo e andamento ficam cifrados. */
export const hubFilings = pgTable(
  "hub_filings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    connectorId: uuid("connector_id")
      .notNull()
      .references(() => hubConnectors.id, { onDelete: "cascade" }),
    kind: text("kind").$type<IntegrationFilingKind>().notNull(),
    status: text("status").$type<IntegrationFilingStatus>().notNull().default("draft"),
    title: text("title").notNull(),
    payloadReference: text("payload_reference").notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Advogado que autorizou; preenchido só no envio. */
    responsibleUserId: uuid("responsible_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    authorizedAt: instant("authorized_at"),
    /** Nome, OAB, IP e resumo do certificado usado. Nunca o certificado. */
    authorizationReference: text("authorization_reference"),
    executionId: uuid("execution_id").references(() => hubExecutions.id, { onDelete: "set null" }),
    message: text("message"),
    resultReference: text("result_reference"),
    trackingReference: text("tracking_reference"),
    lastTrackedAt: instant("last_tracked_at"),
    /** Tribunal + processo + conteúdo da petição: impede protocolar a mesma peça duas vezes. */
    fingerprint: text("fingerprint"),
    ...timestamps,
  },
  (table) => [
    index("hub_filings_org_created_idx").on(table.organizationId, table.createdAt),
    uniqueIndex("hub_filings_fingerprint_unique")
      .on(table.organizationId, table.fingerprint)
      .where(sql`${table.status} in ('sending', 'protocolled', 'uncertain')`),
  ],
);

/** Leitura de documentos baixados dos sites oficiais. */
export const hubImports = pgTable(
  "hub_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    connectorId: uuid("connector_id")
      .notNull()
      .references(() => hubConnectors.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    status: text("status").$type<"processed" | "needs_ocr" | "unreadable">().notNull(),
    resultReference: text("result_reference").notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("hub_imports_document_unique").on(table.connectorId, table.documentId),
    index("hub_imports_org_idx").on(table.organizationId, table.createdAt),
  ],
);
