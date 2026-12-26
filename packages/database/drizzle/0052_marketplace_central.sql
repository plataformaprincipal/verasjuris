ALTER TABLE "marketplace_requests" ADD COLUMN IF NOT EXISTS "routing_status" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "marketplace_partners" (
  "user_id" uuid PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "kind" text NOT NULL,
  "name" text NOT NULL,
  "profession" text NOT NULL,
  "registration" text,
  "presentation" text DEFAULT '' NOT NULL,
  "category_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "states" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "remote" boolean DEFAULT true NOT NULL,
  "available" boolean DEFAULT true NOT NULL,
  "capacity" integer DEFAULT 5 NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "review_notes" text,
  "reviewed_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketplace_partners_status_idx" ON "marketplace_partners" ("status", "available");
--> statement-breakpoint
ALTER TABLE "marketplace_partners" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "marketplace_routings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "request_id" uuid NOT NULL REFERENCES "marketplace_requests"("id") ON DELETE cascade,
  "partner_user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "status" text DEFAULT 'offered' NOT NULL,
  "assigned_by_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "reason" text,
  "expires_at" timestamp with time zone NOT NULL,
  "responded_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketplace_routings_request_idx" ON "marketplace_routings" ("request_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketplace_routings_partner_idx" ON "marketplace_routings" ("partner_user_id", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "marketplace_routings_due_idx" ON "marketplace_routings" ("status", "expires_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "marketplace_routings_current_unique" ON "marketplace_routings" ("request_id") WHERE "status" in ('offered', 'accepted');
--> statement-breakpoint
ALTER TABLE "marketplace_routings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_service_categories" ADD COLUMN IF NOT EXISTS "questions" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
UPDATE "marketplace_service_categories" SET "questions" = CASE "key"
  WHEN 'traducao' THEN '["De qual idioma para qual?", "Quantas páginas?", "Precisa ser juramentada?"]'::jsonb
  WHEN 'pericia_calculos' THEN '["Qual cálculo ou perícia você precisa?", "Já existe processo?", "Para quando?"]'::jsonb
  WHEN 'despachante' THEN '["Qual certidão ou serviço?", "Em qual cidade e estado?", "Para quando?"]'::jsonb
  WHEN 'modelos_digitais' THEN '["Para que você vai usar?", "Prefere Word, Excel ou PDF?"]'::jsonb
  WHEN 'cursos_materiais' THEN '["Qual assunto?", "Para qual prova ou uso?"]'::jsonb
  ELSE '["Qual é o objetivo?", "Existe algum prazo?"]'::jsonb
END WHERE "questions" = '[]'::jsonb;
--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "persona" text;
--> statement-breakpoint
ALTER TABLE "backoffice_areas" ADD COLUMN IF NOT EXISTS "organization_id" uuid REFERENCES "organizations"("id") ON DELETE cascade;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "backoffice_areas_org_idx" ON "backoffice_areas" ("organization_id", "position");
--> statement-breakpoint
ALTER TABLE "backoffice_lists" ADD COLUMN IF NOT EXISTS "rules" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "backoffice_rule_runs" (
  "record_id" uuid NOT NULL REFERENCES "backoffice_records"("id") ON DELETE cascade,
  "rule_id" text NOT NULL,
  "stamp" text NOT NULL,
  "list_id" uuid NOT NULL REFERENCES "backoffice_lists"("id") ON DELETE cascade,
  "result" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "backoffice_rule_runs_pk" PRIMARY KEY ("record_id", "rule_id", "stamp")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "backoffice_rule_runs_list_idx" ON "backoffice_rule_runs" ("list_id", "created_at");
--> statement-breakpoint
ALTER TABLE "backoffice_rule_runs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_dashboards" (
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "widgets" jsonb NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "user_dashboards_pk" PRIMARY KEY ("user_id", "organization_id")
);
--> statement-breakpoint
ALTER TABLE "user_dashboards" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "study_cards" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE cascade,
  "deck" text NOT NULL,
  "front" text NOT NULL,
  "back" text NOT NULL,
  "due_on" date NOT NULL,
  "interval_days" integer DEFAULT 0 NOT NULL,
  "ease" integer DEFAULT 250 NOT NULL,
  "reviews" integer DEFAULT 0 NOT NULL,
  "lapses" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "study_cards_due_idx" ON "study_cards" ("user_id", "due_on");
--> statement-breakpoint
ALTER TABLE "study_cards" ENABLE ROW LEVEL SECURITY;
