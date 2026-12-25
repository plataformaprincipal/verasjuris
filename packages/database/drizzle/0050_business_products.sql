CREATE TABLE IF NOT EXISTS "service_jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "order_id" uuid REFERENCES "commerce_orders"("id") ON DELETE set null,
  "buyer_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "sku_code" text NOT NULL,
  "title" text NOT NULL,
  "status" text DEFAULT 'open' NOT NULL,
  "steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "sessions_included" integer DEFAULT 0 NOT NULL,
  "assigned_to_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "thread_id" uuid REFERENCES "chat_threads"("id") ON DELETE set null,
  "due_at" timestamp with time zone,
  "delivery_note" text,
  "started_at" timestamp with time zone,
  "delivered_at" timestamp with time zone,
  "accepted_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "service_jobs_org_idx" ON "service_jobs" ("organization_id", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "service_jobs_status_idx" ON "service_jobs" ("status", "created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "service_jobs_order_sku_unique" ON "service_jobs" ("order_id", "sku_code");
--> statement-breakpoint
ALTER TABLE "service_jobs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "service_sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "job_id" uuid NOT NULL REFERENCES "service_jobs"("id") ON DELETE cascade,
  "status" text DEFAULT 'requested' NOT NULL,
  "options" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "note" text,
  "starts_at" timestamp with time zone,
  "duration_minutes" integer DEFAULT 60 NOT NULL,
  "meeting_url" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "service_sessions_job_idx" ON "service_sessions" ("job_id");
--> statement-breakpoint
ALTER TABLE "service_sessions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "data_imports" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "job_id" uuid REFERENCES "service_jobs"("id") ON DELETE set null,
  "created_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "kind" text NOT NULL,
  "file_name" text NOT NULL,
  "status" text DEFAULT 'preview' NOT NULL,
  "rows" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "problems" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "created_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "total" integer DEFAULT 0 NOT NULL,
  "finished_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "data_imports_org_idx" ON "data_imports" ("organization_id", "created_at");
--> statement-breakpoint
ALTER TABLE "data_imports" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "api_usage_daily" (
  "api_client_id" uuid NOT NULL REFERENCES "api_clients"("id") ON DELETE cascade,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "day" date NOT NULL,
  "calls" integer DEFAULT 0 NOT NULL,
  CONSTRAINT "api_usage_daily_pk" PRIMARY KEY ("api_client_id", "day")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "api_usage_daily_org_idx" ON "api_usage_daily" ("organization_id", "day");
--> statement-breakpoint
ALTER TABLE "api_usage_daily" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "api_webhook_deliveries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "endpoint_id" uuid NOT NULL REFERENCES "public_api_webhook_endpoints"("id") ON DELETE cascade,
  "source_id" uuid NOT NULL,
  "event" text NOT NULL,
  "payload" jsonb NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
  "response_status" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "api_webhook_deliveries_unique" ON "api_webhook_deliveries" ("endpoint_id", "source_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "api_webhook_deliveries_due_idx" ON "api_webhook_deliveries" ("status", "next_attempt_at");
--> statement-breakpoint
ALTER TABLE "api_webhook_deliveries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "organization_domains" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "domain" text NOT NULL,
  "token" text NOT NULL,
  "verified_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "organization_domains_org_domain_unique" ON "organization_domains" ("organization_id", "domain");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "organization_domains_domain_idx" ON "organization_domains" ("domain");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "organization_domains_verified_unique" ON "organization_domains" ("domain") WHERE "verified_at" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "organization_domains" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "external_identities" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "source" text NOT NULL,
  "subject" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "external_identities_subject_unique" ON "external_identities" ("organization_id", "source", "subject");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "external_identities_user_idx" ON "external_identities" ("user_id");
--> statement-breakpoint
ALTER TABLE "external_identities" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sso_login_states" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "state_hash" text NOT NULL UNIQUE,
  "browser_hash" text NOT NULL,
  "nonce" text NOT NULL,
  "code_verifier" text NOT NULL,
  "redirect_uri" text NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "used_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "sso_login_states" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "scim_tokens" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "token_hash" text NOT NULL UNIQUE,
  "last_used_at" timestamp with time zone,
  "revoked_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "scim_tokens_org_idx" ON "scim_tokens" ("organization_id");
--> statement-breakpoint
ALTER TABLE "scim_tokens" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "dedicated_environments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "url" text NOT NULL,
  "region" text,
  "status" text DEFAULT 'pending' NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "last_check_at" timestamp with time zone,
  "last_online_at" timestamp with time zone,
  "last_error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "dedicated_environments_org_url_unique" ON "dedicated_environments" ("organization_id", "url");
--> statement-breakpoint
ALTER TABLE "dedicated_environments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "public_api_webhook_endpoints" ADD COLUMN IF NOT EXISTS "failures" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "public_api_webhook_endpoints" ADD COLUMN IF NOT EXISTS "last_delivery_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "white_label_configs" ADD COLUMN IF NOT EXISTS "logo_data" text;
--> statement-breakpoint
ALTER TABLE "white_label_configs" ADD COLUMN IF NOT EXISTS "support_email" text;
--> statement-breakpoint
ALTER TABLE "chat_threads" ADD COLUMN IF NOT EXISTS "urgent" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "chat_threads" ADD COLUMN IF NOT EXISTS "due_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "chat_threads" ADD COLUMN IF NOT EXISTS "first_response_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "chat_threads" ADD COLUMN IF NOT EXISTS "alerts_sent" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "audit_events_occurred_idx" ON "audit_events" ("occurred_at");
