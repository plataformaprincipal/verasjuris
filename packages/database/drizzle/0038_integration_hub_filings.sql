-- Peticionamento e importação documental da Central de Integrações. Só tabelas novas, com RLS.
CREATE TABLE IF NOT EXISTS "hub_filings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"connector_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"title" text NOT NULL,
	"payload_reference" text NOT NULL,
	"created_by_user_id" uuid,
	"responsible_user_id" uuid,
	"authorized_at" timestamp with time zone,
	"authorization_reference" text,
	"execution_id" uuid,
	"message" text,
	"result_reference" text,
	"tracking_reference" text,
	"last_tracked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "hub_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"connector_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"created_by_user_id" uuid,
	"status" text NOT NULL,
	"result_reference" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_filings" ADD CONSTRAINT "hub_filings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_filings" ADD CONSTRAINT "hub_filings_connector_id_hub_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."hub_connectors"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_filings" ADD CONSTRAINT "hub_filings_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_filings" ADD CONSTRAINT "hub_filings_responsible_user_id_users_id_fk" FOREIGN KEY ("responsible_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_filings" ADD CONSTRAINT "hub_filings_execution_id_hub_executions_id_fk" FOREIGN KEY ("execution_id") REFERENCES "public"."hub_executions"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_imports" ADD CONSTRAINT "hub_imports_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_imports" ADD CONSTRAINT "hub_imports_connector_id_hub_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."hub_connectors"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_imports" ADD CONSTRAINT "hub_imports_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_imports" ADD CONSTRAINT "hub_imports_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hub_filings_org_created_idx" ON "hub_filings" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "hub_imports_document_unique" ON "hub_imports" USING btree ("connector_id","document_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hub_imports_org_idx" ON "hub_imports" USING btree ("organization_id","created_at");--> statement-breakpoint
ALTER TABLE "hub_filings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hub_imports" ENABLE ROW LEVEL SECURITY;
