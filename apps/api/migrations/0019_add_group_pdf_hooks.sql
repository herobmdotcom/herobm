CREATE TABLE "herobm_core"."customer_group_pdf_hooks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_group_id" uuid NOT NULL,
	"hook_slug" text NOT NULL,
	"report_id" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_customer_group_pdf_hooks_group_hook" UNIQUE("customer_group_id","hook_slug")
);
--> statement-breakpoint
CREATE TABLE "herobm_core"."supplier_group_pdf_hooks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_group_id" uuid NOT NULL,
	"hook_slug" text NOT NULL,
	"report_id" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_supplier_group_pdf_hooks_group_hook" UNIQUE("supplier_group_id","hook_slug")
);
--> statement-breakpoint
ALTER TABLE "herobm_core"."customer_group_pdf_hooks" ADD CONSTRAINT "customer_group_pdf_hooks_customer_group_id_customer_groups_customer_group_id_fk" FOREIGN KEY ("customer_group_id") REFERENCES "herobm_core"."customer_groups"("customer_group_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "herobm_core"."customer_group_pdf_hooks" ADD CONSTRAINT "customer_group_pdf_hooks_report_id_pdf_templates_id_fk" FOREIGN KEY ("report_id") REFERENCES "herobm_core"."pdf_templates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "herobm_core"."supplier_group_pdf_hooks" ADD CONSTRAINT "supplier_group_pdf_hooks_supplier_group_id_supplier_groups_supplier_group_id_fk" FOREIGN KEY ("supplier_group_id") REFERENCES "herobm_core"."supplier_groups"("supplier_group_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "herobm_core"."supplier_group_pdf_hooks" ADD CONSTRAINT "supplier_group_pdf_hooks_report_id_pdf_templates_id_fk" FOREIGN KEY ("report_id") REFERENCES "herobm_core"."pdf_templates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_customer_group_pdf_hooks_report_id" ON "herobm_core"."customer_group_pdf_hooks" USING btree ("report_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_supplier_group_pdf_hooks_report_id" ON "herobm_core"."supplier_group_pdf_hooks" USING btree ("report_id");