CREATE TABLE IF NOT EXISTS "filing_services" (
  "key" text PRIMARY KEY NOT NULL,
  "number" integer NOT NULL,
  "group_key" text NOT NULL,
  "name" text NOT NULL,
  "fixed_cents" bigint,
  "share_bps" integer DEFAULT 0 NOT NULL,
  "share_base" text DEFAULT 'none' NOT NULL,
  "min_cents" bigint,
  "cap_cents" bigint,
  "professional" text DEFAULT 'none' NOT NULL,
  "free_official" boolean DEFAULT false NOT NULL,
  "due_days" integer DEFAULT 5 NOT NULL,
  "documents" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "responsible_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "filing_services" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "filings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "service_key" text REFERENCES "filing_services"("key") ON DELETE set null,
  "title" text NOT NULL,
  "status" text NOT NULL,
  "content_reference" text NOT NULL,
  "files" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "terms" jsonb,
  "base_cents" bigint,
  "price_cents" bigint,
  "official_fees_cents" bigint,
  "quote_note" text,
  "quote_valid_until" timestamp with time zone,
  "urgent" boolean DEFAULT false NOT NULL,
  "due_days" integer DEFAULT 5 NOT NULL,
  "signer_name" text,
  "signer_document_last4" text,
  "accepted_at" timestamp with time zone,
  "proposal_id" uuid REFERENCES "commerce_proposals"("id") ON DELETE set null,
  "paid_at" timestamp with time zone,
  "assignee_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "due_at" timestamp with time zone,
  "protocol" text,
  "office" text,
  "filed_at" timestamp with time zone,
  "done_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "filings_org_idx" ON "filings" ("organization_id", "updated_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "filings_queue_idx" ON "filings" ("status", "due_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "filings_assignee_idx" ON "filings" ("assignee_user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "filings_user_idx" ON "filings" ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "filings_service_idx" ON "filings" ("service_key");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "filings_proposal_unique" ON "filings" ("proposal_id");
--> statement-breakpoint
ALTER TABLE "filings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "filing_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "filing_id" uuid NOT NULL REFERENCES "filings"("id") ON DELETE cascade,
  "actor_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "side" text NOT NULL,
  "kind" text NOT NULL,
  "note" text,
  "document_id" uuid REFERENCES "documents"("id") ON DELETE set null,
  "due_on" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "filing_events_filing_idx" ON "filing_events" ("filing_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "filing_events_actor_idx" ON "filing_events" ("actor_user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "filing_events_document_idx" ON "filing_events" ("document_id");
--> statement-breakpoint
ALTER TABLE "filing_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "filing_shares" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "filing_id" uuid NOT NULL REFERENCES "filings"("id") ON DELETE cascade,
  "base_cents" bigint NOT NULL,
  "share_bps" integer NOT NULL,
  "amount_cents" bigint NOT NULL,
  "explanation" text NOT NULL,
  "document_id" uuid REFERENCES "documents"("id") ON DELETE set null,
  "status" text DEFAULT 'proposed' NOT NULL,
  "client_note" text,
  "proposal_id" uuid REFERENCES "commerce_proposals"("id") ON DELETE set null,
  "created_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "paid_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "filing_shares_filing_idx" ON "filing_shares" ("filing_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "filing_shares_document_idx" ON "filing_shares" ("document_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "filing_shares_creator_idx" ON "filing_shares" ("created_by_user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "filing_shares_proposal_unique" ON "filing_shares" ("proposal_id");
--> statement-breakpoint
ALTER TABLE "filing_shares" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "partner_auctioneers" (
  "user_id" uuid PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "name" text NOT NULL,
  "registration" text NOT NULL,
  "state" text NOT NULL,
  "website" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "partner_auctioneers" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "public_notices" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "kind" text NOT NULL,
  "source" text NOT NULL,
  "external_id" text NOT NULL,
  "auctioneer_user_id" uuid REFERENCES "partner_auctioneers"("user_id") ON DELETE cascade,
  "title" text NOT NULL,
  "description" text NOT NULL,
  "agency" text NOT NULL,
  "modality" text NOT NULL,
  "state" text,
  "city" text,
  "value_cents" bigint,
  "opens_at" timestamp with time zone,
  "closes_at" timestamp with time zone NOT NULL,
  "url" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "public_notices_source_unique" ON "public_notices" ("source", "external_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "public_notices_open_idx" ON "public_notices" ("kind", "closes_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "public_notices_state_idx" ON "public_notices" ("kind", "state", "closes_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "public_notices_new_idx" ON "public_notices" ("created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "public_notices_auctioneer_idx" ON "public_notices" ("auctioneer_user_id");
--> statement-breakpoint
ALTER TABLE "public_notices" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "notice_alerts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "kind" text NOT NULL,
  "terms" text,
  "state" text,
  "checked_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notice_alerts_org_idx" ON "notice_alerts" ("organization_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notice_alerts_user_idx" ON "notice_alerts" ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notice_alerts_checked_idx" ON "notice_alerts" ("checked_at");
--> statement-breakpoint
ALTER TABLE "notice_alerts" ENABLE ROW LEVEL SECURITY;
