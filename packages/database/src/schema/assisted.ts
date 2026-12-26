/**
 * Assistido, consultas salvas e parceiros: o sistema prepara, a pessoa envia no site oficial e
 * um advogado verificado pode assumir o caso com autorização do cliente.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { documents } from "./documents.js";
import { organizations, users } from "./identity.js";
import { legalMatters } from "./matters.js";

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const timestamps = {
  createdAt: instant("created_at").notNull().defaultNow(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
};

/** Edição do Admin sobre o roteiro que vem no sistema. Sem linha, vale o original. */
export const assistedGuides = pgTable("assisted_guides", {
  key: text("key").primaryKey(),
  active: boolean("active").notNull().default(true),
  content: jsonb("content").$type<Record<string, unknown>>(),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  ...timestamps,
});

export type AssistedDocumentState = { key: string; done: boolean; documentId: string | null };

export const assistedRequests = pgTable(
  "assisted_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    legalMatterId: uuid("legal_matter_id").references(() => legalMatters.id, {
      onDelete: "set null",
    }),
    guideKey: text("guide_key").notNull(),
    serviceKey: text("service_key").notNull(),
    title: text("title").notNull(),
    actingAs: text("acting_as").$type<"self" | "representative">().notNull(),
    status: text("status")
      .$type<"preparing" | "filed" | "requirement" | "closed">()
      .notNull()
      .default("preparing"),
    /** Respostas cifradas: podem trazer dados de saúde e de renda. */
    answersReference: text("answers_reference"),
    documents: jsonb("documents").$type<AssistedDocumentState[]>().notNull().default([]),
    protocolNumber: text("protocol_number"),
    protocolDate: date("protocol_date", { mode: "string" }),
    receiptDocumentId: uuid("receipt_document_id").references(() => documents.id, {
      onDelete: "set null",
    }),
    outcome: text("outcome").$type<"granted" | "partial" | "denied" | "withdrawn">(),
    ...timestamps,
  },
  (table) => [
    index("assisted_requests_org_idx").on(table.organizationId, table.updatedAt),
    index("assisted_requests_matter_idx").on(table.legalMatterId),
  ],
);

export const assistedDeadlines = pgTable(
  "assisted_deadlines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => assistedRequests.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    actor: text("actor").$type<"party" | "agency">().notNull(),
    basis: text("basis").notNull(),
    dueOn: date("due_on", { mode: "string" }).notNull(),
    doneAt: instant("done_at"),
    /** Menor aviso já enviado, em dias. */
    noticeDays: integer("notice_days"),
    ...timestamps,
  },
  (table) => [
    index("assisted_deadlines_request_idx").on(table.requestId),
    index("assisted_deadlines_due_idx").on(table.dueOn).where(sql`${table.doneAt} is null`),
  ],
);

/** Pesquisa feita no site oficial, guardada como prova no caso. */
export const lookupRecords = pgTable(
  "lookup_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    legalMatterId: uuid("legal_matter_id").references(() => legalMatters.id, {
      onDelete: "set null",
    }),
    sourceKey: text("source_key").notNull(),
    term: text("term").notNull(),
    resultUrl: text("result_url"),
    notes: text("notes"),
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (table) => [index("lookup_records_org_idx").on(table.organizationId, table.createdAt)],
);

export const partnerAccounts = pgTable("partner_accounts", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  professionalName: text("professional_name").notNull(),
  oabNumber: text("oab_number").notNull(),
  oabState: text("oab_state").notNull(),
  areas: jsonb("areas").$type<string[]>().notNull(),
  states: jsonb("states").$type<string[]>().notNull(),
  available: boolean("available").notNull().default(true),
  status: text("status")
    .$type<"pending" | "approved" | "rejected" | "suspended">()
    .notNull()
    .default("pending"),
  reviewNotes: text("review_notes"),
  reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  reviewedAt: instant("reviewed_at"),
  ...timestamps,
});

export const partnerCases = pgTable(
  "partner_cases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    requestId: uuid("request_id")
      .notNull()
      .references(() => assistedRequests.id, { onDelete: "cascade" }),
    clientUserId: uuid("client_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    area: text("area").notNull(),
    stateCode: text("state_code").notNull(),
    summary: text("summary").notNull(),
    shareDocuments: boolean("share_documents").notNull(),
    consentAt: instant("consent_at").notNull(),
    /** Quando o cliente autorizou o advogado a dar entrada em nome dele. */
    filingAuthorizedAt: instant("filing_authorized_at"),
    status: text("status")
      .$type<"open" | "accepted" | "closed" | "cancelled">()
      .notNull()
      .default("open"),
    partnerUserId: uuid("partner_user_id").references(() => users.id, { onDelete: "set null" }),
    declinedUserIds: jsonb("declined_user_ids").$type<string[]>().notNull().default([]),
    acceptedAt: instant("accepted_at"),
    closedAt: instant("closed_at"),
    /** Condição vigente no aceite: mudar o programa não altera casos já aceitos. */
    commissionBps: integer("commission_bps").notNull().default(0),
    feeCents: integer("fee_cents"),
    commissionCents: integer("commission_cents"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("partner_cases_request_active_unique")
      .on(table.requestId)
      .where(sql`${table.status} in ('open', 'accepted')`),
    index("partner_cases_open_idx").on(table.status, table.area, table.stateCode),
    index("partner_cases_partner_idx").on(table.partnerUserId, table.status),
  ],
);

/** Uma linha só. Nasce desligada: ligar exige advogado que validou o modelo. */
export const partnerProgram = pgTable("partner_program", {
  id: text("id").primaryKey().default("default"),
  mode: text("mode").$type<"off" | "commission" | "monthly">().notNull().default("off"),
  commissionBps: integer("commission_bps").notNull().default(0),
  monthlyCents: integer("monthly_cents").notNull().default(0),
  legalReviewer: text("legal_reviewer"),
  legalReviewedAt: instant("legal_reviewed_at"),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  ...timestamps,
});
