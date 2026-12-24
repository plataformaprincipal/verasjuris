CREATE TABLE "assisted_deadlines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"label" text NOT NULL,
	"actor" text NOT NULL,
	"basis" text NOT NULL,
	"due_on" date NOT NULL,
	"done_at" timestamp with time zone,
	"notice_days" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "assisted_guides" (
	"key" text PRIMARY KEY NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"content" jsonb,
	"updated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "assisted_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"legal_matter_id" uuid,
	"guide_key" text NOT NULL,
	"service_key" text NOT NULL,
	"title" text NOT NULL,
	"acting_as" text NOT NULL,
	"status" text DEFAULT 'preparing' NOT NULL,
	"answers_reference" text,
	"documents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"protocol_number" text,
	"protocol_date" date,
	"receipt_document_id" uuid,
	"outcome" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "lookup_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"created_by_user_id" uuid,
	"legal_matter_id" uuid,
	"source_key" text NOT NULL,
	"term" text NOT NULL,
	"result_url" text,
	"notes" text,
	"document_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "partner_accounts" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"professional_name" text NOT NULL,
	"oab_number" text NOT NULL,
	"oab_state" text NOT NULL,
	"areas" jsonb NOT NULL,
	"states" jsonb NOT NULL,
	"available" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"review_notes" text,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "partner_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"client_user_id" uuid NOT NULL,
	"area" text NOT NULL,
	"state_code" text NOT NULL,
	"summary" text NOT NULL,
	"share_documents" boolean NOT NULL,
	"consent_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"partner_user_id" uuid,
	"declined_user_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"accepted_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"commission_bps" integer DEFAULT 0 NOT NULL,
	"fee_cents" integer,
	"commission_cents" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "partner_program" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"mode" text DEFAULT 'off' NOT NULL,
	"commission_bps" integer DEFAULT 0 NOT NULL,
	"monthly_cents" integer DEFAULT 0 NOT NULL,
	"legal_reviewer" text,
	"legal_reviewed_at" timestamp with time zone,
	"updated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "assisted_deadlines" ADD CONSTRAINT "assisted_deadlines_request_id_assisted_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."assisted_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assisted_guides" ADD CONSTRAINT "assisted_guides_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assisted_requests" ADD CONSTRAINT "assisted_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assisted_requests" ADD CONSTRAINT "assisted_requests_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assisted_requests" ADD CONSTRAINT "assisted_requests_legal_matter_id_legal_matters_id_fk" FOREIGN KEY ("legal_matter_id") REFERENCES "public"."legal_matters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assisted_requests" ADD CONSTRAINT "assisted_requests_receipt_document_id_documents_id_fk" FOREIGN KEY ("receipt_document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lookup_records" ADD CONSTRAINT "lookup_records_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lookup_records" ADD CONSTRAINT "lookup_records_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lookup_records" ADD CONSTRAINT "lookup_records_legal_matter_id_legal_matters_id_fk" FOREIGN KEY ("legal_matter_id") REFERENCES "public"."legal_matters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lookup_records" ADD CONSTRAINT "lookup_records_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_accounts" ADD CONSTRAINT "partner_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_accounts" ADD CONSTRAINT "partner_accounts_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_cases" ADD CONSTRAINT "partner_cases_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_cases" ADD CONSTRAINT "partner_cases_request_id_assisted_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."assisted_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_cases" ADD CONSTRAINT "partner_cases_client_user_id_users_id_fk" FOREIGN KEY ("client_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_cases" ADD CONSTRAINT "partner_cases_partner_user_id_users_id_fk" FOREIGN KEY ("partner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_program" ADD CONSTRAINT "partner_program_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assisted_deadlines_request_idx" ON "assisted_deadlines" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "assisted_deadlines_due_idx" ON "assisted_deadlines" USING btree ("due_on") WHERE "assisted_deadlines"."done_at" is null;--> statement-breakpoint
CREATE INDEX "assisted_requests_org_idx" ON "assisted_requests" USING btree ("organization_id","updated_at");--> statement-breakpoint
CREATE INDEX "assisted_requests_matter_idx" ON "assisted_requests" USING btree ("legal_matter_id");--> statement-breakpoint
CREATE INDEX "lookup_records_org_idx" ON "lookup_records" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_cases_request_active_unique" ON "partner_cases" USING btree ("request_id") WHERE "partner_cases"."status" in ('open', 'accepted');--> statement-breakpoint
CREATE INDEX "partner_cases_open_idx" ON "partner_cases" USING btree ("status","area","state_code");--> statement-breakpoint
CREATE INDEX "partner_cases_partner_idx" ON "partner_cases" USING btree ("partner_user_id","status");--> statement-breakpoint
ALTER TABLE "assisted_guides" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assisted_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assisted_deadlines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "lookup_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "partner_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "partner_cases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "partner_program" ENABLE ROW LEVEL SECURITY;
