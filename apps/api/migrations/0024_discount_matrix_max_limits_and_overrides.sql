ALTER TABLE "herobm_core"."discount_matrix" DROP CONSTRAINT IF EXISTS "discount_matrix_group_product_unq";--> statement-breakpoint
ALTER TABLE "herobm_core"."discount_matrix" DROP CONSTRAINT IF EXISTS "discount_matrix_customer_product_unq";--> statement-breakpoint
ALTER TABLE "herobm_core"."discount_matrix" DROP CONSTRAINT IF EXISTS "discount_matrix_owner_check";--> statement-breakpoint
ALTER TABLE "herobm_core"."discount_matrix" ALTER COLUMN "discount_percentage" SET DATA TYPE numeric(5, 2);--> statement-breakpoint
ALTER TABLE "herobm_core"."discount_matrix" ALTER COLUMN "discount_percentage" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "herobm_core"."discount_matrix" ADD COLUMN IF NOT EXISTS "max_discount_percentage" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "herobm_core"."sales_orders" ADD COLUMN IF NOT EXISTS "discount_limit_override_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "herobm_core"."sales_orders" ADD COLUMN IF NOT EXISTS "discount_limit_override_by" text;--> statement-breakpoint
ALTER TABLE "herobm_core"."sales_orders" ADD COLUMN IF NOT EXISTS "discount_limit_override_reason" text;--> statement-breakpoint
ALTER TABLE "herobm_core"."projects" ADD COLUMN IF NOT EXISTS "discount_limit_override_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "herobm_core"."projects" ADD COLUMN IF NOT EXISTS "discount_limit_override_by" text;--> statement-breakpoint
ALTER TABLE "herobm_core"."projects" ADD COLUMN IF NOT EXISTS "discount_limit_override_reason" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "discount_matrix_scope_unq" ON "herobm_core"."discount_matrix" USING btree (COALESCE("customer_group_id", '00000000-0000-0000-0000-000000000000'::uuid),COALESCE("customer_id", '00000000-0000-0000-0000-000000000000'::uuid),COALESCE("product_group_id", '00000000-0000-0000-0000-000000000000'::uuid));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_discount_matrix_product_group" ON "herobm_core"."discount_matrix" USING btree ("product_group_id");--> statement-breakpoint
ALTER TABLE "herobm_core"."discount_matrix" DROP CONSTRAINT IF EXISTS "discount_matrix_value_present_check";--> statement-breakpoint
ALTER TABLE "herobm_core"."discount_matrix" ADD CONSTRAINT "discount_matrix_value_present_check" CHECK (discount_percentage IS NOT NULL OR max_discount_percentage IS NOT NULL);--> statement-breakpoint
ALTER TABLE "herobm_core"."discount_matrix" DROP CONSTRAINT IF EXISTS "discount_matrix_bounds_check";--> statement-breakpoint
ALTER TABLE "herobm_core"."discount_matrix" ADD CONSTRAINT "discount_matrix_bounds_check" CHECK ((discount_percentage IS NULL OR (discount_percentage >= 0 AND discount_percentage <= 100)) AND (max_discount_percentage IS NULL OR (max_discount_percentage >= 0 AND max_discount_percentage <= 100)));--> statement-breakpoint
ALTER TABLE "herobm_core"."discount_matrix" DROP CONSTRAINT IF EXISTS "discount_matrix_default_lte_max_check";--> statement-breakpoint
ALTER TABLE "herobm_core"."discount_matrix" ADD CONSTRAINT "discount_matrix_default_lte_max_check" CHECK (discount_percentage IS NULL OR max_discount_percentage IS NULL OR discount_percentage <= max_discount_percentage);--> statement-breakpoint
ALTER TABLE "herobm_core"."discount_matrix" ADD CONSTRAINT "discount_matrix_owner_check" CHECK (NOT (customer_group_id IS NOT NULL AND customer_id IS NOT NULL));