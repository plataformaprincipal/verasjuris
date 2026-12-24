CREATE TABLE IF NOT EXISTS "commerce_proposals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "requested_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "sku_code" text NOT NULL,
  "status" text DEFAULT 'requested' NOT NULL,
  "need" text NOT NULL,
  "amount_cents" bigint,
  "interval" text,
  "limits" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "conditions" text,
  "valid_until" timestamp with time zone,
  "sent_at" timestamp with time zone,
  "decided_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "commerce_proposals" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "commerce_proposals_org_idx" ON "commerce_proposals" ("organization_id","status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "commerce_proposals_status_idx" ON "commerce_proposals" ("status","created_at");
--> statement-breakpoint
ALTER TABLE "professional_services" ADD COLUMN IF NOT EXISTS "sponsored_at" timestamp with time zone;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "marketplace_service_views" (
  "service_id" uuid NOT NULL REFERENCES "professional_services"("id") ON DELETE cascade,
  "day" date NOT NULL,
  "views" integer DEFAULT 0 NOT NULL,
  CONSTRAINT "marketplace_service_views_pk" PRIMARY KEY ("service_id","day")
);
--> statement-breakpoint
ALTER TABLE "marketplace_service_views" ENABLE ROW LEVEL SECURITY;
