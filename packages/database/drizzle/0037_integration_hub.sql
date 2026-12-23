-- Central Universal de Integrações. Só cria objetos novos; não altera tabelas existentes.
-- RLS sem políticas: o acesso é exclusivo da API, dona das tabelas (ver 0034).
DO $$ BEGIN
 CREATE TYPE "public"."hub_access_mode" AS ENUM('public_api', 'contracted_api', 'accreditation', 'document_import', 'external_redirect');
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 CREATE TYPE "public"."hub_connector_status" AS ENUM('structured', 'configured', 'homologated', 'operational', 'unavailable');
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 CREATE TYPE "public"."hub_execution_status" AS ENUM('running', 'succeeded', 'failed', 'cached', 'uncertain');
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 CREATE TYPE "public"."hub_request_status" AS ENUM('submitted', 'in_review', 'needs_info', 'approved', 'rejected', 'available', 'cancelled');
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "hub_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connector_id" uuid NOT NULL,
	"organization_id" uuid,
	"secret_reference" text NOT NULL,
	"filled_fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by_user_id" uuid,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "hub_connectors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"owner_organization_id" uuid,
	"source" text DEFAULT 'custom' NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"modules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"purpose" text NOT NULL,
	"access_mode" "hub_access_mode" NOT NULL,
	"protocol" text DEFAULT 'none' NOT NULL,
	"status" "hub_connector_status" DEFAULT 'structured' NOT NULL,
	"official_url" text,
	"docs_url" text,
	"base_url" text,
	"native_path" text,
	"auth" jsonb NOT NULL,
	"credential_scope" text DEFAULT 'none' NOT NULL,
	"operations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"limitations" text,
	"credits_per_call" integer DEFAULT 0 NOT NULL,
	"cost_cents" integer DEFAULT 0 NOT NULL,
	"price_cents" integer DEFAULT 0 NOT NULL,
	"cache_ttl_seconds" integer DEFAULT 0 NOT NULL,
	"timeout_ms" integer DEFAULT 15000 NOT NULL,
	"monthly_limit_org" integer,
	"monthly_limit_user" integer,
	"plan_limits" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"operation_tests" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"homologated_at" timestamp with time zone,
	"homologated_by_user_id" uuid,
	"status_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "hub_executions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connector_id" uuid NOT NULL,
	"organization_id" uuid,
	"user_id" uuid,
	"operation_key" text NOT NULL,
	"mode" text DEFAULT 'live' NOT NULL,
	"mutating" boolean DEFAULT false NOT NULL,
	"status" "hub_execution_status" DEFAULT 'running' NOT NULL,
	"request_hash" text NOT NULL,
	"idempotency_key" text,
	"lock_key" text,
	"http_status" integer,
	"latency_ms" integer,
	"error_code" text,
	"message" text,
	"credits" integer DEFAULT 0 NOT NULL,
	"cost_cents" integer DEFAULT 0 NOT NULL,
	"price_cents" integer DEFAULT 0 NOT NULL,
	"output_reference" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "hub_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"requested_by_user_id" uuid,
	"system_name" text NOT NULL,
	"purpose" text NOT NULL,
	"protocol" text NOT NULL,
	"base_url" text,
	"docs_url" text,
	"auth_description" text,
	"desired_operations" text,
	"handles_personal_data" boolean NOT NULL,
	"expected_monthly_calls" integer,
	"status" "hub_request_status" DEFAULT 'submitted' NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"technical_ok" boolean DEFAULT false NOT NULL,
	"security_ok" boolean DEFAULT false NOT NULL,
	"history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_by_user_id" uuid,
	"connector_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "hub_response_cache" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connector_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"payload_reference" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "hub_webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"webhook_id" uuid NOT NULL,
	"payload_hash" text NOT NULL,
	"payload_reference" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "hub_webhooks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connector_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"signature_header" text,
	"secret_reference" text,
	"active" boolean DEFAULT true NOT NULL,
	"last_received_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_connections" ADD CONSTRAINT "hub_connections_connector_id_hub_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."hub_connectors"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_connections" ADD CONSTRAINT "hub_connections_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_connections" ADD CONSTRAINT "hub_connections_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_connectors" ADD CONSTRAINT "hub_connectors_owner_organization_id_organizations_id_fk" FOREIGN KEY ("owner_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_connectors" ADD CONSTRAINT "hub_connectors_homologated_by_user_id_users_id_fk" FOREIGN KEY ("homologated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_executions" ADD CONSTRAINT "hub_executions_connector_id_hub_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."hub_connectors"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_executions" ADD CONSTRAINT "hub_executions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_executions" ADD CONSTRAINT "hub_executions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_requests" ADD CONSTRAINT "hub_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_requests" ADD CONSTRAINT "hub_requests_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_requests" ADD CONSTRAINT "hub_requests_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_requests" ADD CONSTRAINT "hub_requests_connector_id_hub_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."hub_connectors"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_response_cache" ADD CONSTRAINT "hub_response_cache_connector_id_hub_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."hub_connectors"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_response_cache" ADD CONSTRAINT "hub_response_cache_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_webhook_events" ADD CONSTRAINT "hub_webhook_events_webhook_id_hub_webhooks_id_fk" FOREIGN KEY ("webhook_id") REFERENCES "public"."hub_webhooks"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_webhooks" ADD CONSTRAINT "hub_webhooks_connector_id_hub_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."hub_connectors"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_webhooks" ADD CONSTRAINT "hub_webhooks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "hub_connections_org_unique" ON "hub_connections" USING btree ("connector_id","organization_id") WHERE "hub_connections"."organization_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "hub_connections_platform_unique" ON "hub_connections" USING btree ("connector_id") WHERE "hub_connections"."organization_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "hub_connectors_key_unique" ON "hub_connectors" USING btree ("key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hub_connectors_owner_idx" ON "hub_connectors" USING btree ("owner_organization_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hub_connectors_status_idx" ON "hub_connectors" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "hub_executions_lock_unique" ON "hub_executions" USING btree ("lock_key");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "hub_executions_idempotency_unique" ON "hub_executions" USING btree ("organization_id","connector_id","idempotency_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hub_executions_org_started_idx" ON "hub_executions" USING btree ("organization_id","started_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hub_executions_connector_started_idx" ON "hub_executions" USING btree ("connector_id","started_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hub_requests_org_idx" ON "hub_requests" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hub_requests_status_due_idx" ON "hub_requests" USING btree ("status","due_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "hub_response_cache_unique" ON "hub_response_cache" USING btree ("organization_id","connector_id","request_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hub_response_cache_expires_idx" ON "hub_response_cache" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "hub_webhook_events_unique" ON "hub_webhook_events" USING btree ("webhook_id","payload_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hub_webhook_events_received_idx" ON "hub_webhook_events" USING btree ("received_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "hub_webhooks_token_unique" ON "hub_webhooks" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hub_webhooks_org_idx" ON "hub_webhooks" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "hub_connections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hub_connectors" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hub_executions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hub_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hub_response_cache" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hub_webhook_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hub_webhooks" ENABLE ROW LEVEL SECURITY;
