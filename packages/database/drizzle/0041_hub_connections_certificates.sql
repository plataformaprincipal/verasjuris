ALTER TABLE "hub_connections" ADD COLUMN "status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "hub_connections" ADD COLUMN "account_label" text;--> statement-breakpoint
ALTER TABLE "hub_connections" ADD COLUMN "last_tested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hub_connections" ADD COLUMN "last_test_message" text;--> statement-breakpoint
ALTER TABLE "hub_connections" ADD COLUMN "allowed_user_ids" jsonb;--> statement-breakpoint
CREATE TABLE "hub_certificates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"holder_name" text NOT NULL,
	"holder_document" text,
	"issuer" text NOT NULL,
	"serial_number" text NOT NULL,
	"valid_to" timestamp with time zone NOT NULL,
	"secret_reference" text NOT NULL,
	"allowed_user_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_used_at" timestamp with time zone,
	"expiry_notice_days" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hub_certificates" ADD CONSTRAINT "hub_certificates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_certificates" ADD CONSTRAINT "hub_certificates_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hub_certificates_serial_unique" ON "hub_certificates" USING btree ("organization_id","owner_user_id","serial_number");--> statement-breakpoint
CREATE INDEX "hub_certificates_valid_to_idx" ON "hub_certificates" USING btree ("valid_to");--> statement-breakpoint
ALTER TABLE "hub_certificates" ENABLE ROW LEVEL SECURITY;
