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
