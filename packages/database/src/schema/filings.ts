/** Serviços extrajudiciais conduzidos pela equipe, percentual sobre ganho e busca de leilões. */
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { commerceProposals } from "./commerce.js";
import { documents } from "./documents.js";
import { organizations, users } from "./identity.js";

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const cents = (name: string) => bigint(name, { mode: "number" });
const stamps = {
  createdAt: instant("created_at").notNull().defaultNow(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
};

/** Preços e regras: tudo editável no Admin. */
export const filingServices = pgTable("filing_services", {
  key: text("key").primaryKey(),
  number: integer("number").notNull(),
  groupKey: text("group_key").notNull(),
  name: text("name").notNull(),
  fixedCents: cents("fixed_cents"),
  shareBps: integer("share_bps").notNull().default(0),
  shareBase: text("share_base").notNull().default("none"),
  minCents: cents("min_cents"),
  capCents: cents("cap_cents"),
  professional: text("professional").notNull().default("none"),
  freeOfficial: boolean("free_official").notNull().default(false),
  dueDays: integer("due_days").notNull().default(5),
  documents: jsonb("documents").$type<string[]>().notNull().default([]),
  responsibleUserId: uuid("responsible_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  active: boolean("active").notNull().default(true),
  ...stamps,
});

export type FilingFile = { label: string; documentId: string | null };
export const filings = pgTable(
  "filings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Nulo enquanto é um pedido fora do catálogo. */
    serviceKey: text("service_key").references(() => filingServices.key, { onDelete: "set null" }),
    title: text("title").notNull(),
    status: text("status").notNull(),
    /** Relato e minuta, cifrados. */
    contentReference: text("content_reference").notNull(),
    files: jsonb("files").$type<FilingFile[]>().notNull().default([]),
    /** Condições congeladas: mudar o catálogo não muda este pedido. */
    terms: jsonb("terms").$type<Record<string, unknown>>(),
    baseCents: cents("base_cents"),
    priceCents: cents("price_cents"),
    officialFeesCents: cents("official_fees_cents"),
    quoteNote: text("quote_note"),
    quoteValidUntil: instant("quote_valid_until"),
    urgent: boolean("urgent").notNull().default(false),
    dueDays: integer("due_days").notNull().default(5),
    signerName: text("signer_name"),
    signerDocumentLast4: text("signer_document_last4"),
    acceptedAt: instant("accepted_at"),
    proposalId: uuid("proposal_id").references(() => commerceProposals.id, {
      onDelete: "set null",
    }),
    paidAt: instant("paid_at"),
    assigneeUserId: uuid("assignee_user_id").references(() => users.id, { onDelete: "set null" }),
    dueAt: instant("due_at"),
    protocol: text("protocol"),
    office: text("office"),
    filedAt: instant("filed_at"),
    doneAt: instant("done_at"),
    ...stamps,
  },
  (table) => [
    index("filings_org_idx").on(table.organizationId, table.updatedAt),
    index("filings_queue_idx").on(table.status, table.dueAt),
    index("filings_assignee_idx").on(table.assigneeUserId),
    index("filings_user_idx").on(table.userId),
    index("filings_service_idx").on(table.serviceKey),
    uniqueIndex("filings_proposal_unique").on(table.proposalId),
  ],
);

export const filingEvents = pgTable(
  "filing_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    filingId: uuid("filing_id")
      .notNull()
      .references(() => filings.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    /** client | staff | system */
    side: text("side").notNull(),
    kind: text("kind").notNull(),
    note: text("note"),
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "set null" }),
    dueOn: text("due_on"),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("filing_events_filing_idx").on(table.filingId, table.createdAt),
    index("filing_events_actor_idx").on(table.actorUserId),
    index("filing_events_document_idx").on(table.documentId),
  ],
);

/** Percentual sobre o que o cliente ganhou. Só vira cobrança depois que ele aceita o valor. */
export const filingShares = pgTable(
  "filing_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    filingId: uuid("filing_id")
      .notNull()
      .references(() => filings.id, { onDelete: "cascade" }),
    baseCents: cents("base_cents").notNull(),
    shareBps: integer("share_bps").notNull(),
    amountCents: cents("amount_cents").notNull(),
    explanation: text("explanation").notNull(),
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "set null" }),
    status: text("status").notNull().default("proposed"),
    clientNote: text("client_note"),
    proposalId: uuid("proposal_id").references(() => commerceProposals.id, {
      onDelete: "set null",
    }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    paidAt: instant("paid_at"),
    ...stamps,
  },
  (table) => [
    index("filing_shares_filing_idx").on(table.filingId),
    index("filing_shares_document_idx").on(table.documentId),
    index("filing_shares_creator_idx").on(table.createdByUserId),
    uniqueIndex("filing_shares_proposal_unique").on(table.proposalId),
  ],
);

/** Leiloeiro com matrícula conferida; só ele publica lote. */
export const partnerAuctioneers = pgTable("partner_auctioneers", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  registration: text("registration").notNull(),
  state: text("state").notNull(),
  website: text("website").notNull(),
  status: text("status").$type<"pending" | "approved" | "refused">().notNull().default("pending"),
  ...stamps,
});

/** Leilões e licitações abertos: PNCP e leiloeiros parceiros. */
export const publicNotices = pgTable(
  "public_notices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull(),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    auctioneerUserId: uuid("auctioneer_user_id").references(() => partnerAuctioneers.userId, {
      onDelete: "cascade",
    }),
    title: text("title").notNull(),
    description: text("description").notNull(),
    agency: text("agency").notNull(),
    modality: text("modality").notNull(),
    state: text("state"),
    city: text("city"),
    valueCents: cents("value_cents"),
    opensAt: instant("opens_at"),
    closesAt: instant("closes_at").notNull(),
    url: text("url").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("public_notices_source_unique").on(table.source, table.externalId),
    index("public_notices_open_idx").on(table.kind, table.closesAt),
    index("public_notices_state_idx").on(table.kind, table.state, table.closesAt),
    index("public_notices_new_idx").on(table.createdAt),
    index("public_notices_auctioneer_idx").on(table.auctioneerUserId),
  ],
);

export const noticeAlerts = pgTable(
  "notice_alerts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    terms: text("terms"),
    state: text("state"),
    checkedAt: instant("checked_at").notNull().defaultNow(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("notice_alerts_org_idx").on(table.organizationId),
    index("notice_alerts_user_idx").on(table.userId),
    index("notice_alerts_checked_idx").on(table.checkedAt),
  ],
);
