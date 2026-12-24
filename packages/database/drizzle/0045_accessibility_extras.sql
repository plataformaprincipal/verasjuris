ALTER TABLE "accessibility_preferences" ADD COLUMN IF NOT EXISTS "extras" jsonb NOT NULL DEFAULT '{}'::jsonb;
