/** Arquivos enviados, conversas entre pessoas, atendimento e dinheiro dos parceiros. */
import {
  bigint,
  boolean,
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
import { users } from "./identity.js";
import { marketplaceEngagements, professionalServices } from "./marketplace.js";

const moment = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const created = () => moment("created_at").notNull().defaultNow();

export type MediaRef = { id: string; name: string; mimeType: string; sizeBytes: number };

export const mediaFiles = pgTable(
  "media_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** draft (só quem enviou vê) | social | thread | service | product | receipt */
    scope: text("scope").notNull(),
    scopeId: uuid("scope_id"),
    storageKey: text("storage_key").notNull(),
    name: text("name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    createdAt: created(),
  },
  (table) => [index("media_files_owner_idx").on(table.ownerUserId)],
);

export const chatThreads = pgTable(
  "chat_threads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** order (cliente e parceiro) | support (pessoa e VerasJuris) | direct (rede social) */
    kind: text("kind").notNull(),
    /** Só no atendimento: client | partner. */
    audience: text("audience"),
    subject: text("subject").notNull(),
    /** open | waiting_team | waiting_user | closed */
    status: text("status").notNull().default("open"),
    priority: text("priority").notNull().default("normal"),
    engagementId: uuid("engagement_id").references(() => marketplaceEngagements.id, {
      onDelete: "cascade",
    }),
    /** Urgência de quem contratou Suporte Crítico, com hora para a primeira resposta. */
    urgent: boolean("urgent").notNull().default(false),
    dueAt: moment("due_at"),
    firstResponseAt: moment("first_response_at"),
    alertsSent: integer("alerts_sent").notNull().default(0),
    pairKey: text("pair_key"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    assignedToUserId: uuid("assigned_to_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    lastMessageAt: moment("last_message_at").notNull().defaultNow(),
    createdAt: created(),
    updatedAt: moment("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("chat_threads_pair_unique").on(table.pairKey),
    index("chat_threads_kind_status_idx").on(table.kind, table.status, table.lastMessageAt),
  ],
);

export const chatParticipants = pgTable(
  "chat_participants",
  {
    threadId: uuid("thread_id")
      .notNull()
      .references(() => chatThreads.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastReadAt: moment("last_read_at"),
    createdAt: created(),
  },
  (table) => [
    primaryKey({ columns: [table.threadId, table.userId] }),
    index("chat_participants_user_idx").on(table.userId),
  ],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => chatThreads.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    fromTeam: boolean("from_team").notNull().default(false),
    body: text("body").notNull(),
    attachments: jsonb("attachments").$type<MediaRef[]>().notNull().default([]),
    deletedAt: moment("deleted_at"),
    createdAt: created(),
  },
  (table) => [index("chat_messages_thread_idx").on(table.threadId, table.createdAt)],
);

export const partnerPayouts = pgTable("partner_payouts", {
  id: uuid("id").primaryKey().defaultRandom(),
  partnerUserId: uuid("partner_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
  method: text("method").notNull().default("pix"),
  reference: text("reference"),
  note: text("note"),
  receiptMediaId: uuid("receipt_media_id").references(() => mediaFiles.id, {
    onDelete: "set null",
  }),
  paidAt: moment("paid_at").notNull(),
  paidByUserId: uuid("paid_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: created(),
});

/** Quanto cada venda rende ao parceiro. A plataforma recebe primeiro e repassa depois. */
export const partnerEarnings = pgTable(
  "partner_earnings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => marketplaceEngagements.id, { onDelete: "restrict" }),
    paymentIntentId: uuid("payment_intent_id"),
    partnerUserId: uuid("partner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    grossCents: bigint("gross_cents", { mode: "number" }).notNull(),
    feeCents: bigint("fee_cents", { mode: "number" }).notNull().default(0),
    commissionCents: bigint("commission_cents", { mode: "number" }).notNull().default(0),
    refundedCents: bigint("refunded_cents", { mode: "number" }).notNull().default(0),
    netCents: bigint("net_cents", { mode: "number" }).notNull(),
    /** held | available | paid | refunded | disputed */
    status: text("status").notNull().default("held"),
    availableAt: moment("available_at"),
    payoutId: uuid("payout_id").references(() => partnerPayouts.id, { onDelete: "set null" }),
    createdAt: created(),
    updatedAt: moment("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("partner_earnings_engagement_unique").on(table.engagementId),
    index("partner_earnings_partner_status_idx").on(table.partnerUserId, table.status),
  ],
);

/** Chave Pix do parceiro, cifrada. Só a administração financeira abre, na hora do repasse. */
export const partnerPayoutAccounts = pgTable("partner_payout_accounts", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  holderName: text("holder_name").notNull(),
  pixKeyType: text("pix_key_type").notNull(),
  secretReference: text("secret_reference").notNull(),
  lastDigits: text("last_digits").notNull(),
  updatedAt: moment("updated_at").notNull().defaultNow(),
});

export const marketplaceCoupons = pgTable(
  "marketplace_coupons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull(),
    percent: integer("percent"),
    amountCents: bigint("amount_cents", { mode: "number" }),
    minCents: bigint("min_cents", { mode: "number" }).notNull().default(0),
    maxUses: integer("max_uses"),
    used: integer("used").notNull().default(0),
    validUntil: moment("valid_until"),
    active: boolean("active").notNull().default(true),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: created(),
  },
  (table) => [uniqueIndex("marketplace_coupons_code_unique").on(table.code)],
);

export const marketplaceFavorites = pgTable(
  "marketplace_favorites",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    serviceId: uuid("service_id")
      .notNull()
      .references(() => professionalServices.id, { onDelete: "cascade" }),
    createdAt: created(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.serviceId] })],
);

export const socialStories = pgTable(
  "social_stories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body"),
    mediaId: uuid("media_id").references(() => mediaFiles.id, { onDelete: "set null" }),
    mediaType: text("media_type"),
    expiresAt: moment("expires_at").notNull(),
    createdAt: created(),
  },
  (table) => [index("social_stories_author_idx").on(table.authorUserId, table.expiresAt)],
);

export const socialStoryViews = pgTable(
  "social_story_views",
  {
    storyId: uuid("story_id")
      .notNull()
      .references(() => socialStories.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: created(),
  },
  (table) => [primaryKey({ columns: [table.storyId, table.userId] })],
);
