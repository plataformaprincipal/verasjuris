CREATE TABLE IF NOT EXISTS "practice_records" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "kind" text NOT NULL,
  "title" text NOT NULL,
  "status" text NOT NULL,
  "mode" text,
  "content_reference" text NOT NULL,
  "seconds" integer DEFAULT 0 NOT NULL,
  "sources" integer DEFAULT 0 NOT NULL,
  "grant_id" uuid REFERENCES "organization_commercial_grants"("id") ON DELETE set null,
  "consent_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "practice_records_owner_idx" ON "practice_records" ("organization_id", "user_id", "kind");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "practice_records_user_idx" ON "practice_records" ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "practice_records_usage_idx" ON "practice_records" ("organization_id", "kind", "created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "practice_records_grant_unique" ON "practice_records" ("grant_id");
--> statement-breakpoint
ALTER TABLE "practice_records" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "piece_prompts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "piece_key" text NOT NULL,
  "prompt" text NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "piece_prompts_owner_unique" ON "piece_prompts" ("organization_id", "user_id", "piece_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "piece_prompts_user_idx" ON "piece_prompts" ("user_id");
--> statement-breakpoint
ALTER TABLE "piece_prompts" ENABLE ROW LEVEL SECURITY;
