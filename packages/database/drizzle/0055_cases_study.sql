ALTER TABLE "marketplace_requests" ADD COLUMN IF NOT EXISTS "area_key" text;
--> statement-breakpoint
ALTER TABLE "marketplace_partners" ADD COLUMN IF NOT EXISTS "area_keys" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "education_courses" ADD COLUMN IF NOT EXISTS "sale_format" text;
--> statement-breakpoint
ALTER TABLE "education_courses" ADD COLUMN IF NOT EXISTS "sale_reviewer" text;
--> statement-breakpoint
ALTER TABLE "education_courses" ADD COLUMN IF NOT EXISTS "sale_approved_at" timestamp with time zone;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "case_stories" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "title" text NOT NULL,
  "area_key" text,
  "case_key" text,
  "status" text DEFAULT 'draft' NOT NULL,
  "urgent" text,
  "content_reference" text NOT NULL,
  "kit_key" text,
  "kit_grant_id" uuid,
  "kit_versions" integer DEFAULT 0 NOT NULL,
  "marketplace_request_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "case_stories_org_idx" ON "case_stories" ("organization_id", "updated_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "case_stories_grant_unique" ON "case_stories" ("kit_grant_id");
--> statement-breakpoint
ALTER TABLE "case_stories" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "legal_insights" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "source" text NOT NULL,
  "external_id" text NOT NULL,
  "area_key" text NOT NULL,
  "title" text NOT NULL,
  "summary" text NOT NULL,
  "thesis" text,
  "court" text NOT NULL,
  "rapporteur" text,
  "decided_on" text NOT NULL,
  "url" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "legal_insights_source_unique" ON "legal_insights" ("source", "external_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "legal_insights_area_idx" ON "legal_insights" ("area_key", "decided_on");
--> statement-breakpoint
ALTER TABLE "legal_insights" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "insight_choices" (
  "organization_id" uuid PRIMARY KEY NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "area_keys" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "insight_choices" ENABLE ROW LEVEL SECURITY;
