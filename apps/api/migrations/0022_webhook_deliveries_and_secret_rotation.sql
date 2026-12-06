DO $$ BEGIN
  CREATE TYPE "herobm_core"."webhook_delivery_status" AS ENUM('pending', 'succeeded', 'failed', 'dead_letter');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "herobm_core"."webhook_deliveries" (
	"delivery_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"outbox_id" uuid,
	"webhook_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"status" "herobm_core"."webhook_delivery_status" NOT NULL,
	"attempt_count" integer NOT NULL,
	"http_status" integer,
	"latency_ms" integer,
	"response_snippet" text,
	"last_error" text,
	"delivered_at" timestamp with time zone,
	"created_on" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "herobm_core"."webhooks" ADD COLUMN IF NOT EXISTS "previous_secret_key" text;--> statement-breakpoint
ALTER TABLE "herobm_core"."webhooks" ADD COLUMN IF NOT EXISTS "previous_secret_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "herobm_core"."webhooks" ADD COLUMN IF NOT EXISTS "description" text;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "herobm_core"."webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_outbox_id_outbox_outbox_id_fk" FOREIGN KEY ("outbox_id") REFERENCES "herobm_core"."outbox"("outbox_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "herobm_core"."webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_webhook_id_webhooks_webhook_id_fk" FOREIGN KEY ("webhook_id") REFERENCES "herobm_core"."webhooks"("webhook_id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_webhook_deliveries_webhook_created" ON "herobm_core"."webhook_deliveries" USING btree ("webhook_id","created_on");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_webhook_deliveries_outbox_id" ON "herobm_core"."webhook_deliveries" USING btree ("outbox_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_webhook_deliveries_status" ON "herobm_core"."webhook_deliveries" USING btree ("status");