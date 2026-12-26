ALTER TABLE "practice_records" ADD COLUMN IF NOT EXISTS "extra_grant_id" uuid REFERENCES "organization_commercial_grants"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "practice_records" ADD COLUMN IF NOT EXISTS "covered" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "practice_records_extra_unique" ON "practice_records" ("extra_grant_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "custom_pieces" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "name" text NOT NULL,
  "area" text NOT NULL,
  "document_type" text DEFAULT 'other' NOT NULL,
  "prompt" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "custom_pieces_owner_idx" ON "custom_pieces" ("organization_id", "user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "custom_pieces_user_idx" ON "custom_pieces" ("user_id");
--> statement-breakpoint
ALTER TABLE "custom_pieces" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "public_decisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "source" text NOT NULL,
  "external_id" text NOT NULL,
  "court" text NOT NULL,
  "body" text,
  "author" text,
  "process_number" text,
  "class_name" text,
  "decided_on" text NOT NULL,
  "subject" text,
  "excerpt" text NOT NULL,
  "url" text,
  "outcome" text,
  "evidence" text[] DEFAULT '{}' NOT NULL,
  "value_cents" bigint,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "public_decisions_source_unique" ON "public_decisions" ("source", "external_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "public_decisions_court_idx" ON "public_decisions" ("court", "decided_on");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "public_decisions_author_idx" ON "public_decisions" ("author", "decided_on");
--> statement-breakpoint
ALTER TABLE "public_decisions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "strategic_opportunities" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "record_id" uuid REFERENCES "practice_records"("id") ON DELETE cascade,
  "tool_key" text NOT NULL,
  "title" text NOT NULL,
  "basis" text DEFAULT '' NOT NULL,
  "risk" text DEFAULT 'medio' NOT NULL,
  "status" text DEFAULT 'potencial' NOT NULL,
  "potential_cents" bigint,
  "recognized_cents" bigint,
  "received_cents" bigint,
  "fee_cents" bigint,
  "due_on" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "strategic_opportunities_owner_idx" ON "strategic_opportunities" ("organization_id", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "strategic_opportunities_user_idx" ON "strategic_opportunities" ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "strategic_opportunities_record_idx" ON "strategic_opportunities" ("record_id");
--> statement-breakpoint
ALTER TABLE "strategic_opportunities" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "news_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "source" text NOT NULL,
  "url" text NOT NULL,
  "category" text NOT NULL,
  "title" text NOT NULL,
  "summary" text NOT NULL,
  "published_at" timestamp with time zone NOT NULL,
  "hidden" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "news_items_url_unique" ON "news_items" ("url");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "news_items_day_idx" ON "news_items" ("published_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "news_items_category_idx" ON "news_items" ("category", "published_at");
--> statement-breakpoint
ALTER TABLE "news_items" ENABLE ROW LEVEL SECURITY;
