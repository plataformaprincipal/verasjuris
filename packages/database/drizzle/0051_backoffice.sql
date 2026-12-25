CREATE TABLE IF NOT EXISTS "backoffice_areas" (
  "key" text PRIMARY KEY NOT NULL,
  "section" text NOT NULL,
  "name" text NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "icon" text DEFAULT 'folder' NOT NULL,
  "href" text,
  "position" integer DEFAULT 0 NOT NULL,
  "hidden" boolean DEFAULT false NOT NULL,
  "built_in" boolean DEFAULT false NOT NULL,
  "roles" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "backoffice_areas" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "backoffice_lists" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "area_key" text NOT NULL REFERENCES "backoffice_areas"("key") ON DELETE cascade,
  "name" text NOT NULL,
  "fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "status_field" text,
  "position" integer DEFAULT 0 NOT NULL,
  "archived_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "backoffice_lists_area_idx" ON "backoffice_lists" ("area_key", "position");
--> statement-breakpoint
ALTER TABLE "backoffice_lists" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "backoffice_records" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "list_id" uuid NOT NULL REFERENCES "backoffice_lists"("id") ON DELETE cascade,
  "values" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "external_id" text,
  "source_values" jsonb,
  "archived_at" timestamp with time zone,
  "created_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "updated_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "backoffice_records_list_idx" ON "backoffice_records" ("list_id", "created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "backoffice_records_external_unique" ON "backoffice_records" ("list_id", "external_id");
--> statement-breakpoint
ALTER TABLE "backoffice_records" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "backoffice_connections" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "area_key" text NOT NULL REFERENCES "backoffice_areas"("key") ON DELETE cascade,
  "list_id" uuid REFERENCES "backoffice_lists"("id") ON DELETE cascade,
  "provider" text NOT NULL,
  "name" text NOT NULL,
  "config" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "mapping" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "secret_reference" text,
  "token_hash" text,
  "status" text DEFAULT 'active' NOT NULL,
  "last_sync_at" timestamp with time zone,
  "last_ok_at" timestamp with time zone,
  "last_error" text,
  "created_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "backoffice_connections_area_idx" ON "backoffice_connections" ("area_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "backoffice_connections_sync_idx" ON "backoffice_connections" ("status", "last_sync_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "backoffice_connections_token_unique" ON "backoffice_connections" ("token_hash");
--> statement-breakpoint
ALTER TABLE "backoffice_connections" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "backoffice_metrics" (
  "connection_id" uuid NOT NULL REFERENCES "backoffice_connections"("id") ON DELETE cascade,
  "day" date NOT NULL,
  "campaign_id" text NOT NULL,
  "campaign_name" text NOT NULL,
  "currency" text DEFAULT 'BRL' NOT NULL,
  "spend_cents" bigint DEFAULT 0 NOT NULL,
  "impressions" bigint DEFAULT 0 NOT NULL,
  "clicks" bigint DEFAULT 0 NOT NULL,
  "sessions" bigint DEFAULT 0 NOT NULL,
  "conversions" double precision DEFAULT 0 NOT NULL,
  "value_cents" bigint DEFAULT 0 NOT NULL,
  PRIMARY KEY ("connection_id", "day", "campaign_id")
);
--> statement-breakpoint
ALTER TABLE "backoffice_metrics" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "backoffice_outbox" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "connection_id" uuid NOT NULL REFERENCES "backoffice_connections"("id") ON DELETE cascade,
  "payload" jsonb NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "next_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "backoffice_outbox_next_idx" ON "backoffice_outbox" ("next_at");
--> statement-breakpoint
ALTER TABLE "backoffice_outbox" ENABLE ROW LEVEL SECURITY;
