/** Grupos da rede, chamadas nas conversas e avisos no aparelho. */
import {
  bigserial,
  boolean,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./identity.js";
import { chatThreads } from "./inbox.js";
import { socialGroups, socialPosts } from "./social.js";

const moment = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const created = () => moment("created_at").notNull().defaultNow();
const user = (name: string) =>
  uuid(name)
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });

export const socialGroupMembers = pgTable(
  "social_group_members",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => socialGroups.id, { onDelete: "cascade" }),
    userId: user("user_id"),
    role: text("role").$type<"owner" | "moderator" | "member">().notNull().default("member"),
    status: text("status").$type<"active" | "pending" | "banned">().notNull().default("active"),
    createdAt: created(),
  },
  (table) => [
    primaryKey({ name: "social_group_members_pk", columns: [table.groupId, table.userId] }),
    index("social_group_members_user_idx").on(table.userId, table.status),
  ],
);

export const socialPollVotes = pgTable(
  "social_poll_votes",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => socialPosts.id, { onDelete: "cascade" }),
    userId: user("user_id"),
    optionId: text("option_id").notNull(),
    createdAt: created(),
  },
  (table) => [primaryKey({ name: "social_poll_votes_pk", columns: [table.postId, table.userId] })],
);

/** Uma chamada aberta por conversa. O som e a imagem vão de aparelho a aparelho, sem gravação. */
export const chatCalls = pgTable(
  "chat_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => chatThreads.id, { onDelete: "cascade" }),
    startedByUserId: user("started_by_user_id"),
    video: boolean("video").notNull().default(false),
    answeredAt: moment("answered_at"),
    endedAt: moment("ended_at"),
    createdAt: created(),
  },
  (table) => [
    uniqueIndex("chat_calls_open_unique").on(table.threadId).where(sql`${table.endedAt} is null`),
  ],
);

export const chatCallPeople = pgTable(
  "chat_call_people",
  {
    callId: uuid("call_id")
      .notNull()
      .references(() => chatCalls.id, { onDelete: "cascade" }),
    userId: user("user_id"),
    /** Muda a cada entrada: quem recarrega a tela conecta de novo. */
    session: text("session").notNull(),
    declined: boolean("declined").notNull().default(false),
    seenAt: moment("seen_at").notNull().defaultNow(),
    leftAt: moment("left_at"),
  },
  (table) => [primaryKey({ name: "chat_call_people_pk", columns: [table.callId, table.userId] })],
);

export const chatCallSignals = pgTable(
  "chat_call_signals",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    callId: uuid("call_id")
      .notNull()
      .references(() => chatCalls.id, { onDelete: "cascade" }),
    fromUserId: user("from_user_id"),
    toUserId: user("to_user_id"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: created(),
  },
  (table) => [index("chat_call_signals_to_idx").on(table.callId, table.toUserId, table.id)],
);

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: user("user_id"),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: created(),
  },
  (table) => [
    uniqueIndex("push_subscriptions_endpoint_unique").on(table.endpoint),
    index("push_subscriptions_user_idx").on(table.userId),
  ],
);
