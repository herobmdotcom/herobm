ALTER TABLE "herobm_core"."api_keys" ADD COLUMN IF NOT EXISTS "scopes" jsonb;--> statement-breakpoint
ALTER TABLE "herobm_core"."api_keys" ADD COLUMN IF NOT EXISTS "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "herobm_core"."api_keys" ADD COLUMN IF NOT EXISTS "last_used_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_api_keys_prefix" ON "herobm_core"."api_keys" USING btree ("prefix");