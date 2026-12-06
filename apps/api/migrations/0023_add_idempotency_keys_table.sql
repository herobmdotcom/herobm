CREATE TABLE IF NOT EXISTS "herobm_core"."idempotency_keys" (
	"actor" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"request_hash" text NOT NULL,
	"state" text NOT NULL,
	"status_code" integer,
	"response_body" jsonb,
	"created_on" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "idempotency_keys_actor_idempotency_key_pk" PRIMARY KEY("actor","idempotency_key")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_idempotency_keys_expires_at" ON "herobm_core"."idempotency_keys" USING btree ("expires_at");