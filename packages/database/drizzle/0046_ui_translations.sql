CREATE TABLE IF NOT EXISTS "ui_translations" (
  "locale" text NOT NULL,
  "source_hash" text NOT NULL,
  "source" text NOT NULL,
  "text" text NOT NULL,
  "reviewed" boolean NOT NULL DEFAULT false,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("locale", "source_hash")
);
--> statement-breakpoint
ALTER TABLE "ui_translations" ENABLE ROW LEVEL SECURITY;
