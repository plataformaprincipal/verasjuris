CREATE TABLE IF NOT EXISTS "media_files" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "scope" text NOT NULL,
  "scope_id" uuid,
  "storage_key" text NOT NULL,
  "name" text NOT NULL,
  "mime_type" text NOT NULL,
  "size_bytes" bigint NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "media_files_owner_idx" ON "media_files" ("owner_user_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "chat_threads" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "kind" text NOT NULL,
  "audience" text,
  "subject" text NOT NULL,
  "status" text NOT NULL DEFAULT 'open',
  "priority" text NOT NULL DEFAULT 'normal',
  "engagement_id" uuid REFERENCES "marketplace_engagements"("id") ON DELETE CASCADE,
  "pair_key" text,
  "created_by_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "assigned_to_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "last_message_at" timestamp with time zone NOT NULL DEFAULT now(),
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "chat_threads_pair_unique" ON "chat_threads" ("pair_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chat_threads_kind_status_idx" ON "chat_threads" ("kind", "status", "last_message_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "chat_participants" (
  "thread_id" uuid NOT NULL REFERENCES "chat_threads"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "last_read_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("thread_id", "user_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chat_participants_user_idx" ON "chat_participants" ("user_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "chat_messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "thread_id" uuid NOT NULL REFERENCES "chat_threads"("id") ON DELETE CASCADE,
  "author_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "from_team" boolean NOT NULL DEFAULT false,
  "body" text NOT NULL,
  "attachments" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chat_messages_thread_idx" ON "chat_messages" ("thread_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "partner_payouts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "partner_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "amount_cents" bigint NOT NULL,
  "method" text NOT NULL DEFAULT 'pix',
  "reference" text,
  "note" text,
  "receipt_media_id" uuid REFERENCES "media_files"("id") ON DELETE SET NULL,
  "paid_at" timestamp with time zone NOT NULL,
  "paid_by_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "partner_earnings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "engagement_id" uuid NOT NULL REFERENCES "marketplace_engagements"("id") ON DELETE RESTRICT,
  "payment_intent_id" uuid,
  "partner_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "gross_cents" bigint NOT NULL,
  "fee_cents" bigint NOT NULL DEFAULT 0,
  "commission_cents" bigint NOT NULL DEFAULT 0,
  "refunded_cents" bigint NOT NULL DEFAULT 0,
  "net_cents" bigint NOT NULL,
  "status" text NOT NULL DEFAULT 'held',
  "available_at" timestamp with time zone,
  "payout_id" uuid REFERENCES "partner_payouts"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "partner_earnings_engagement_unique" ON "partner_earnings" ("engagement_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "partner_earnings_partner_status_idx" ON "partner_earnings" ("partner_user_id", "status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "partner_payout_accounts" (
  "user_id" uuid PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "holder_name" text NOT NULL,
  "pix_key_type" text NOT NULL,
  "secret_reference" text NOT NULL,
  "last_digits" text NOT NULL,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "marketplace_coupons" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code" text NOT NULL,
  "percent" integer,
  "amount_cents" bigint,
  "min_cents" bigint NOT NULL DEFAULT 0,
  "max_uses" integer,
  "used" integer NOT NULL DEFAULT 0,
  "valid_until" timestamp with time zone,
  "active" boolean NOT NULL DEFAULT true,
  "created_by_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "marketplace_coupons_code_unique" ON "marketplace_coupons" ("code");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "marketplace_favorites" (
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "service_id" uuid NOT NULL REFERENCES "professional_services"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("user_id", "service_id")
);
--> statement-breakpoint
ALTER TABLE "professional_services" ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT 'service';
--> statement-breakpoint
ALTER TABLE "professional_services" ADD COLUMN IF NOT EXISTS "city" text;
--> statement-breakpoint
ALTER TABLE "professional_services" ADD COLUMN IF NOT EXISTS "state" text;
--> statement-breakpoint
ALTER TABLE "professional_services" ADD COLUMN IF NOT EXISTS "image_media_id" uuid REFERENCES "media_files"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "professional_services" ADD COLUMN IF NOT EXISTS "file_media_id" uuid REFERENCES "media_files"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "professional_services" ADD COLUMN IF NOT EXISTS "hidden_reason" text;
--> statement-breakpoint
ALTER TABLE "marketplace_service_categories" ADD COLUMN IF NOT EXISTS "regulated" boolean NOT NULL DEFAULT true;
--> statement-breakpoint
ALTER TABLE "marketplace_requests" ADD COLUMN IF NOT EXISTS "target_professional_id" uuid REFERENCES "users"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "marketplace_requests" ADD COLUMN IF NOT EXISTS "service_id" uuid REFERENCES "professional_services"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "marketplace_deliveries" ADD COLUMN IF NOT EXISTS "attachments" jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "attachments" jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "mentions" jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "social_stories" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "author_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "body" text,
  "media_id" uuid REFERENCES "media_files"("id") ON DELETE SET NULL,
  "media_type" text,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_stories_author_idx" ON "social_stories" ("author_user_id", "expires_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "social_story_views" (
  "story_id" uuid NOT NULL REFERENCES "social_stories"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("story_id", "user_id")
);
--> statement-breakpoint
ALTER TABLE "media_files" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "chat_threads" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "chat_participants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "chat_messages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "partner_payouts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "partner_earnings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "partner_payout_accounts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_coupons" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_favorites" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "social_stories" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "social_story_views" ENABLE ROW LEVEL SECURITY;
