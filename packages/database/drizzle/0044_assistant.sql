CREATE TABLE "assistant_projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id") ON DELETE cascade,
	"user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
	"name" text NOT NULL,
	"instructions" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "assistant_memories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id") ON DELETE cascade,
	"user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
	"enabled" boolean DEFAULT true NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "assistant_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id") ON DELETE cascade,
	"user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
	"conversation_id" uuid,
	"tool" text NOT NULL,
	"summary" text NOT NULL,
	"arguments" jsonb NOT NULL,
	"status" text DEFAULT 'proposed' NOT NULL,
	"result" jsonb,
	"error" text,
	"decided_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "assistant_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL REFERENCES "public"."organizations"("id") ON DELETE cascade,
	"user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
	"title" text NOT NULL,
	"prompt" text NOT NULL,
	"cadence" text NOT NULL,
	"hour" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"conversation_id" uuid,
	"next_run_at" timestamp with time zone NOT NULL,
	"last_run_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "assistant_conversations" ADD COLUMN "project_id" uuid REFERENCES "public"."assistant_projects"("id") ON DELETE set null;--> statement-breakpoint
CREATE INDEX "assistant_projects_user_idx" ON "assistant_projects" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "assistant_memories_user_unique" ON "assistant_memories" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "assistant_actions_user_idx" ON "assistant_actions" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "assistant_schedules_due_idx" ON "assistant_schedules" USING btree ("next_run_at");--> statement-breakpoint
CREATE INDEX "assistant_schedules_user_idx" ON "assistant_schedules" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "ai_usage_user_recorded_idx" ON "ai_usage" USING btree ("user_id","recorded_at");--> statement-breakpoint
ALTER TABLE "assistant_projects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assistant_memories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assistant_actions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assistant_schedules" ENABLE ROW LEVEL SECURITY;
