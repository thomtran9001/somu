CREATE TABLE "app_settings" (
	"key" varchar(60) PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid
);
--> statement-breakpoint
CREATE TABLE "drc_measurements" (
	"id" uuid PRIMARY KEY NOT NULL,
	"measure_date" date NOT NULL,
	"sample" varchar(20) NOT NULL,
	"delivery_kind" varchar(10) NOT NULL,
	"delivery_id" uuid NOT NULL,
	"location" varchar(20) NOT NULL,
	"latex_type" varchar(5) NOT NULL,
	"method" varchar(20) NOT NULL,
	"m1" numeric(14, 4) NOT NULL,
	"m2" numeric(14, 4) NOT NULL,
	"percent" numeric(12, 6) NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"attempt" integer NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "drc_kind" CHECK (delivery_kind IN ('slip','note')),
	CONSTRAINT "drc_location" CHECK (location IN ('Vườn cây','Trạm cân')),
	CONSTRAINT "drc_latex" CHECK (latex_type IN ('MDC','MD')),
	CONSTRAINT "drc_method" CHECK (method IN ('Test nhanh','Sấy mẫu')),
	CONSTRAINT "drc_values" CHECK (m1 > 0 AND m2 >= 0 AND percent >= 0 AND percent <= 100 AND attempt >= 1)
);
--> statement-breakpoint
DROP INDEX "attendance_sheet_uq";--> statement-breakpoint
DROP INDEX "work_reports_team_date_uq";--> statement-breakpoint
ALTER TABLE "workers" ALTER COLUMN "tapping_regime" SET DATA TYPE varchar(60);--> statement-breakpoint
ALTER TABLE "workers" ALTER COLUMN "tapping_regime" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "pc_from" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "pc_to" integer;--> statement-breakpoint
ALTER TABLE "workers" ADD COLUMN "lots" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "app_settings" ADD CONSTRAINT "app_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drc_measurements" ADD CONSTRAINT "drc_measurements_sample_teams_code_fk" FOREIGN KEY ("sample") REFERENCES "public"."teams"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drc_measurements" ADD CONSTRAINT "drc_measurements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drc_measurements" ADD CONSTRAINT "drc_measurements_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "drc_date_idx" ON "drc_measurements" USING btree ("measure_date");--> statement-breakpoint
CREATE INDEX "drc_delivery_idx" ON "drc_measurements" USING btree ("delivery_id");--> statement-breakpoint
CREATE INDEX "attendance_team_date_type_idx" ON "attendance_sheets" USING btree ("work_date","work_type","team_code");--> statement-breakpoint
CREATE INDEX "work_reports_team_date_idx" ON "work_reports" USING btree ("team_code","report_date");--> statement-breakpoint
ALTER TABLE "work_reports" ADD CONSTRAINT "work_reports_reported_max" CHECK (reported_qty <= total_pc) NOT VALID;