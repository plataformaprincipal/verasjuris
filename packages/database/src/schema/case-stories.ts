import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { organizations, users } from "./identity.js";

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/** "Conte seu caso": relato e organização ficam cifrados; aqui fora, só o que a lista precisa. */
export const caseStories = pgTable(
  "case_stories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    areaKey: text("area_key"),
    caseKey: text("case_key"),
    status: text("status")
      .$type<"draft" | "organized" | "confirmed" | "sent">()
      .notNull()
      .default("draft"),
    urgent: text("urgent"),
    contentReference: text("content_reference").notNull(),
    kitKey: text("kit_key"),
    /** Direito comprado que liberou o kit; reembolsado, o kit fecha. */
    kitGrantId: uuid("kit_grant_id"),
    kitVersions: integer("kit_versions").notNull().default(0),
    marketplaceRequestId: uuid("marketplace_request_id"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("case_stories_org_idx").on(table.organizationId, table.updatedAt),
    uniqueIndex("case_stories_grant_unique").on(table.kitGrantId),
  ],
);

/** Decisões oficiais por área, com link. Fonte: dados abertos dos tribunais. */
export const legalInsights = pgTable(
  "legal_insights",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    areaKey: text("area_key").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    thesis: text("thesis"),
    court: text("court").notNull(),
    rapporteur: text("rapporteur"),
    decidedOn: text("decided_on").notNull(),
    url: text("url").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("legal_insights_source_unique").on(table.source, table.externalId),
    index("legal_insights_area_idx").on(table.areaKey, table.decidedOn),
  ],
);

/** Áreas escolhidas por quem assina entendimentos por área. */
export const insightChoices = pgTable("insight_choices", {
  organizationId: uuid("organization_id")
    .primaryKey()
    .references(() => organizations.id, { onDelete: "cascade" }),
  areaKeys: jsonb("area_keys").$type<string[]>().notNull().default([]),
  updatedAt: instant("updated_at").notNull().defaultNow(),
});
