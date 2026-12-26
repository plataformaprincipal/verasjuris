/** Ambiente de trabalho da pessoa: painel montado por ela e cartões de estudo. */
import {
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
import { organizations, users } from "./identity.js";

const moment = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export type DashboardWidgetRow = { key: string; wide: boolean };

export const userDashboards = pgTable(
  "user_dashboards",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    widgets: jsonb("widgets").$type<DashboardWidgetRow[]>().notNull(),
    updatedAt: moment("updated_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "user_dashboards_pk", columns: [table.userId, table.organizationId] }),
  ],
);

/** Cartões de revisão espaçada. São da pessoa: ninguém mais da organização lê. */
export const studyCards = pgTable(
  "study_cards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    deck: text("deck").notNull(),
    front: text("front").notNull(),
    back: text("back").notNull(),
    dueOn: date("due_on", { mode: "string" }).notNull(),
    intervalDays: integer("interval_days").notNull().default(0),
    /** Facilidade em centésimos: 250 = 2,5. */
    ease: integer("ease").notNull().default(250),
    reviews: integer("reviews").notNull().default(0),
    lapses: integer("lapses").notNull().default(0),
    createdAt: moment("created_at").notNull().defaultNow(),
    updatedAt: moment("updated_at").notNull().defaultNow(),
  },
  (table) => [index("study_cards_due_idx").on(table.userId, table.dueOn)],
);

/** Endereço secreto para Google Agenda, Apple e Outlook lerem a agenda. Só o resumo do código fica aqui. */
export const calendarFeeds = pgTable(
  "calendar_feeds",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    createdAt: moment("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "calendar_feeds_pk", columns: [table.userId, table.organizationId] }),
    uniqueIndex("calendar_feeds_token_unique").on(table.tokenHash),
  ],
);
