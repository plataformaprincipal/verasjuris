/** GestaoJuris, Jurimetria do juiz, Fixador de casos e roteiros de peças mudados pela pessoa. */
import {
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { organizationCommercialGrants } from "./commerce.js";
import { organizations, users } from "./identity.js";

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const owner = {
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
};

export const practiceRecords = pgTable(
  "practice_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...owner,
    /** judge, listen ou flow. */
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    status: text("status").notNull(),
    mode: text("mode"),
    /** Tudo o que a pessoa contou ou gravou fica cifrado. */
    contentReference: text("content_reference").notNull(),
    seconds: integer("seconds").notNull().default(0),
    sources: integer("sources").notNull().default(0),
    /** Compra avulsa usada aqui. Cada compra abre um registro só. */
    grantId: uuid("grant_id").references(() => organizationCommercialGrants.id, {
      onDelete: "set null",
    }),
    /** Segundo item pago no mesmo registro, como a petição voltada ao juízo. */
    extraGrantId: uuid("extra_grant_id").references(() => organizationCommercialGrants.id, {
      onDelete: "set null",
    }),
    /** Aberto com a franquia mensal, sem compra avulsa. */
    covered: boolean("covered").notNull().default(false),
    consentAt: instant("consent_at"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("practice_records_owner_idx").on(table.organizationId, table.userId, table.kind),
    index("practice_records_user_idx").on(table.userId),
    index("practice_records_usage_idx").on(table.organizationId, table.kind, table.createdAt),
    uniqueIndex("practice_records_grant_unique").on(table.grantId),
    uniqueIndex("practice_records_extra_unique").on(table.extraGrantId),
  ],
);

export const piecePrompts = pgTable(
  "piece_prompts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...owner,
    pieceKey: text("piece_key").notNull(),
    prompt: text("prompt").notNull(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("piece_prompts_owner_unique").on(
      table.organizationId,
      table.userId,
      table.pieceKey,
    ),
    index("piece_prompts_user_idx").on(table.userId),
  ],
);

/** Peças criadas pela pessoa, com nome, área e roteiro próprios. */
export const customPieces = pgTable(
  "custom_pieces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...owner,
    name: text("name").notNull(),
    area: text("area").notNull(),
    documentType: text("document_type").notNull().default("other"),
    prompt: text("prompt").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("custom_pieces_owner_idx").on(table.organizationId, table.userId),
    index("custom_pieces_user_idx").on(table.userId),
  ],
);

/**
 * Base própria de decisões públicas: só o que saiu em diário ou portal oficial, com a origem.
 * Nada de documento de cliente entra aqui.
 */
export const publicDecisions = pgTable(
  "public_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    court: text("court").notNull(),
    body: text("body"),
    /** Quem assinou ou relatou, em minúsculas e sem acento, para comparar. */
    author: text("author"),
    processNumber: text("process_number"),
    className: text("class_name"),
    decidedOn: text("decided_on").notNull(),
    subject: text("subject"),
    excerpt: text("excerpt").notNull(),
    url: text("url"),
    /** Preenchido quando a leitura classifica: granted, partial, denied ou other. */
    outcome: text("outcome"),
    evidence: text("evidence").array().notNull().default([]),
    valueCents: bigint("value_cents", { mode: "number" }),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("public_decisions_source_unique").on(table.source, table.externalId),
    index("public_decisions_court_idx").on(table.court, table.decidedOn),
    index("public_decisions_author_idx").on(table.author, table.decidedOn),
  ],
);

/** Painel de oportunidades: potencial, reconhecido e recebido são coisas diferentes. */
export const strategicOpportunities = pgTable(
  "strategic_opportunities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...owner,
    recordId: uuid("record_id").references(() => practiceRecords.id, { onDelete: "cascade" }),
    toolKey: text("tool_key").notNull(),
    title: text("title").notNull(),
    basis: text("basis").notNull().default(""),
    risk: text("risk").notNull().default("medio"),
    status: text("status").notNull().default("potencial"),
    potentialCents: bigint("potential_cents", { mode: "number" }),
    recognizedCents: bigint("recognized_cents", { mode: "number" }),
    receivedCents: bigint("received_cents", { mode: "number" }),
    feeCents: bigint("fee_cents", { mode: "number" }),
    dueOn: text("due_on"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("strategic_opportunities_owner_idx").on(table.organizationId, table.status),
    index("strategic_opportunities_user_idx").on(table.userId),
    index("strategic_opportunities_record_idx").on(table.recordId),
  ],
);

/** Notícias do dia: resumo próprio e link da matéria. A foto do veículo não é copiada. */
export const newsItems = pgTable(
  "news_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: text("source").notNull(),
    url: text("url").notNull(),
    category: text("category").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    publishedAt: instant("published_at").notNull(),
    hidden: boolean("hidden").notNull().default(false),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("news_items_url_unique").on(table.url),
    index("news_items_day_idx").on(table.publishedAt),
    index("news_items_category_idx").on(table.category, table.publishedAt),
  ],
);
