/** GestaoJuris, Jurimetria do juiz, Fixador de casos e roteiros de peças mudados pela pessoa. */
import { index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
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
    consentAt: instant("consent_at"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("practice_records_owner_idx").on(table.organizationId, table.userId, table.kind),
    index("practice_records_user_idx").on(table.userId),
    index("practice_records_usage_idx").on(table.organizationId, table.kind, table.createdAt),
    uniqueIndex("practice_records_grant_unique").on(table.grantId),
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
