ALTER TABLE "monetization_products" ALTER COLUMN "homologation_status" TYPE text USING "homologation_status"::text;--> statement-breakpoint
DROP TYPE IF EXISTS "public"."commercial_homologation_status";--> statement-breakpoint
CREATE TABLE "platform_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by_user_id" uuid REFERENCES "public"."users"("id") ON DELETE set null,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "commerce_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id") ON DELETE cascade,
	"user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
	"sku_code" text NOT NULL,
	"commercial_type" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"interval" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"payment_method" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"external_subscription_id" text,
	"current_period_start" timestamp with time zone,
	"current_period_end" timestamp with time zone,
	"bonus_days" integer DEFAULT 0 NOT NULL,
	"replaces_subscription_id" uuid,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "billing_customers" (
	"organization_id" uuid PRIMARY KEY NOT NULL REFERENCES "public"."organizations"("id") ON DELETE cascade,
	"external_customer_id" text NOT NULL,
	"name" text NOT NULL,
	"document_kind" text NOT NULL,
	"document_last4" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "commerce_orders" ADD COLUMN "subscription_id" uuid REFERENCES "public"."commerce_subscriptions"("id") ON DELETE set null;--> statement-breakpoint
ALTER TABLE "commerce_orders" ADD COLUMN "refunded_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "commerce_subscriptions_org_idx" ON "commerce_subscriptions" USING btree ("organization_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "commerce_subscriptions_external_unique" ON "commerce_subscriptions" USING btree ("external_subscription_id");--> statement-breakpoint
CREATE INDEX "commerce_orders_subscription_idx" ON "commerce_orders" USING btree ("subscription_id");--> statement-breakpoint
CREATE INDEX "payment_intents_external_idx" ON "payment_intents" USING btree ("provider_key","external_intent_id");--> statement-breakpoint
ALTER TABLE "platform_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "commerce_subscriptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "billing_customers" ENABLE ROW LEVEL SECURITY;
