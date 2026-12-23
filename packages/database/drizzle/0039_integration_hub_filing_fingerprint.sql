-- Impede protocolar a mesma peça duas vezes. Só acrescenta coluna e índice.
ALTER TABLE "hub_filings" ADD COLUMN IF NOT EXISTS "fingerprint" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "hub_filings_fingerprint_unique" ON "hub_filings" USING btree ("organization_id","fingerprint") WHERE "status" in ('sending', 'protocolled', 'uncertain');
