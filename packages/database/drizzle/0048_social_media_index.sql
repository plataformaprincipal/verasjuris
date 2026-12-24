CREATE INDEX IF NOT EXISTS "social_posts_attachments_idx" ON "social_posts" USING gin ("attachments" jsonb_path_ops);
