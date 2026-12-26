CREATE TABLE IF NOT EXISTS "social_groups" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "rules" text DEFAULT '' NOT NULL,
  "topic" text DEFAULT 'geral' NOT NULL,
  "privacy" text DEFAULT 'public' NOT NULL,
  "created_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "removed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "social_groups" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "social_group_members" (
  "group_id" uuid NOT NULL REFERENCES "social_groups"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "role" text DEFAULT 'member' NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "social_group_members_pk" PRIMARY KEY ("group_id", "user_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_group_members_user_idx" ON "social_group_members" ("user_id", "status");
--> statement-breakpoint
ALTER TABLE "social_group_members" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "kind" text DEFAULT 'post' NOT NULL;
--> statement-breakpoint
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "title" text;
--> statement-breakpoint
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "group_id" uuid REFERENCES "social_groups"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "poll" jsonb;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_posts_group_idx" ON "social_posts" ("group_id", "published_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "social_poll_votes" (
  "post_id" uuid NOT NULL REFERENCES "social_posts"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "option_id" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "social_poll_votes_pk" PRIMARY KEY ("post_id", "user_id")
);
--> statement-breakpoint
ALTER TABLE "social_poll_votes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "chat_calls" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "thread_id" uuid NOT NULL REFERENCES "chat_threads"("id") ON DELETE cascade,
  "started_by_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "video" boolean DEFAULT false NOT NULL,
  "answered_at" timestamp with time zone,
  "ended_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "chat_calls_open_unique" ON "chat_calls" ("thread_id") WHERE "ended_at" is null;
--> statement-breakpoint
ALTER TABLE "chat_calls" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "chat_call_people" (
  "call_id" uuid NOT NULL REFERENCES "chat_calls"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "session" text NOT NULL,
  "declined" boolean DEFAULT false NOT NULL,
  "seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "left_at" timestamp with time zone,
  CONSTRAINT "chat_call_people_pk" PRIMARY KEY ("call_id", "user_id")
);
--> statement-breakpoint
ALTER TABLE "chat_call_people" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "chat_call_signals" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "call_id" uuid NOT NULL REFERENCES "chat_calls"("id") ON DELETE cascade,
  "from_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "to_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "payload" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chat_call_signals_to_idx" ON "chat_call_signals" ("call_id", "to_user_id", "id");
--> statement-breakpoint
ALTER TABLE "chat_call_signals" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "push_subscriptions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "endpoint" text NOT NULL,
  "p256dh" text NOT NULL,
  "auth" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "push_subscriptions_endpoint_unique" ON "push_subscriptions" ("endpoint");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "push_subscriptions_user_idx" ON "push_subscriptions" ("user_id");
--> statement-breakpoint
ALTER TABLE "push_subscriptions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "pushed_at" timestamp with time zone;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "calendar_feeds" (
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "token_hash" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "calendar_feeds_pk" PRIMARY KEY ("user_id", "organization_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "calendar_feeds_token_unique" ON "calendar_feeds" ("token_hash");
--> statement-breakpoint
ALTER TABLE "calendar_feeds" ENABLE ROW LEVEL SECURITY;
