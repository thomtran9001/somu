CREATE TABLE "attendance_entries" (
	"sheet_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	CONSTRAINT "attendance_entries_sheet_id_worker_id_pk" PRIMARY KEY("sheet_id","worker_id")
);
--> statement-breakpoint
CREATE TABLE "attendance_sheets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"team_code" varchar(20),
	"work_date" date NOT NULL,
	"work_type" varchar(10) NOT NULL,
	"garden" varchar(1) NOT NULL,
	"condition" varchar(20),
	"note" text DEFAULT '' NOT NULL,
	"closed_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "attendance_work_type" CHECK (work_type IN ('main','increase','return')),
	CONSTRAINT "attendance_garden" CHECK (garden IN ('A','B','C','D'))
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid,
	"device_id" varchar(100),
	"action" varchar(40) NOT NULL,
	"entity" varchar(40),
	"entity_id" text,
	"before" jsonb,
	"after" jsonb,
	"ip" text
);
--> statement-breakpoint
CREATE TABLE "companies" (
	"code" varchar(10) PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" varchar(100) PRIMARY KEY NOT NULL,
	"user_id" uuid,
	"name" text,
	"user_agent" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_push_at" timestamp with time zone,
	"last_pull_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "generated_note_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"note_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"source_slip_id" uuid NOT NULL,
	"source_line_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	"garden" varchar(1) NOT NULL,
	"kl100" numeric(12, 2) NOT NULL,
	"kl85" numeric(12, 2) NOT NULL,
	CONSTRAINT "gen_lines_garden" CHECK (garden IN ('A','B','C','D')),
	CONSTRAINT "gen_lines_kg" CHECK (kl100 > 0 AND kl85 >= 0)
);
--> statement-breakpoint
CREATE TABLE "generated_delivery_notes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" varchar(40) NOT NULL,
	"note_date" date NOT NULL,
	"vehicle_code" varchar(20) NOT NULL,
	"trip_no" integer NOT NULL,
	"team_code" varchar(20) NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "latex_slip_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slip_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"worker_id" uuid NOT NULL,
	"garden" varchar(1) NOT NULL,
	"weights" numeric(10, 2)[] NOT NULL,
	"kl100" numeric(12, 2) NOT NULL,
	"kl85" numeric(12, 2) NOT NULL,
	"basket_count" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	CONSTRAINT "latex_lines_garden" CHECK (garden IN ('A','B','C','D')),
	CONSTRAINT "latex_lines_weights" CHECK (kl100 >= 0 AND kl85 >= 0 AND basket_count >= 1)
);
--> statement-breakpoint
CREATE TABLE "latex_slips" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slip_date" date NOT NULL,
	"delivery_code" varchar(40) NOT NULL,
	"team_code" varchar(20) NOT NULL,
	"vehicle_code" varchar(20),
	"trip_no" integer NOT NULL,
	"latex_type" varchar(5) NOT NULL,
	"stimulant" boolean DEFAULT true NOT NULL,
	"pefc" boolean DEFAULT true NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "latex_slips_type" CHECK (latex_type IN ('MDC','MD')),
	CONSTRAINT "latex_slips_trip" CHECK (trip_no >= 1)
);
--> statement-breakpoint
CREATE TABLE "permissions" (
	"code" varchar(60) PRIMARY KEY NOT NULL,
	"description" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "role_permissions" (
	"role_code" varchar(30) NOT NULL,
	"permission_code" varchar(60) NOT NULL,
	CONSTRAINT "role_permissions_role_code_permission_code_pk" PRIMARY KEY("role_code","permission_code")
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"code" varchar(30) PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"device_id" varchar(100),
	"refresh_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"ip" text
);
--> statement-breakpoint
CREATE TABLE "sync_changes" (
	"seq" bigserial PRIMARY KEY NOT NULL,
	"entity" varchar(40) NOT NULL,
	"entity_id" uuid NOT NULL,
	"team_codes" text[] NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_conflicts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity" varchar(40) NOT NULL,
	"entity_id" uuid NOT NULL,
	"kind" varchar(20) NOT NULL,
	"user_id" uuid,
	"device_id" varchar(100),
	"mutation_id" uuid NOT NULL,
	"local_data" jsonb,
	"server_record" jsonb,
	"status" varchar(20) DEFAULT 'open' NOT NULL,
	"resolution" varchar(20),
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_operations" (
	"mutation_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid,
	"device_id" varchar(100),
	"entity" varchar(40) NOT NULL,
	"entity_id" uuid NOT NULL,
	"op" varchar(10) NOT NULL,
	"status" varchar(20) NOT NULL,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teams" (
	"code" varchar(20) PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"company_code" varchar(10),
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_roles" (
	"user_id" uuid NOT NULL,
	"role_code" varchar(30) NOT NULL,
	CONSTRAINT "user_roles_user_id_role_code_pk" PRIMARY KEY("user_id","role_code")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" varchar(60) NOT NULL,
	"password_hash" text NOT NULL,
	"team_code" varchar(20),
	"active" boolean DEFAULT true NOT NULL,
	"token_version" integer DEFAULT 0 NOT NULL,
	"last_login_at" timestamp with time zone,
	"password_changed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"code" varchar(20) PRIMARY KEY NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_reports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"team_code" varchar(20) NOT NULL,
	"report_date" date NOT NULL,
	"main_garden" varchar(1) NOT NULL,
	"increase_garden" varchar(1),
	"peel_garden" varchar(1),
	"stimulant_garden" varchar(1),
	"total_pc" integer NOT NULL,
	"pc_no_worker" integer NOT NULL,
	"absent_pc" integer DEFAULT 0 NOT NULL,
	"cross_pc" integer DEFAULT 0 NOT NULL,
	"reported_qty" integer NOT NULL,
	"condition" varchar(20),
	"rest_reason" text DEFAULT '' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "work_reports_main_garden" CHECK (main_garden IN ('A','B','C','D')),
	CONSTRAINT "work_reports_counts" CHECK (absent_pc >= 0 AND cross_pc >= 0 AND total_pc >= 0 AND pc_no_worker >= 0),
	CONSTRAINT "work_reports_valid" CHECK (absent_pc + pc_no_worker <= total_pc AND reported_qty >= 0),
	CONSTRAINT "work_reports_formula" CHECK (reported_qty = total_pc - absent_pc - pc_no_worker + cross_pc),
	CONSTRAINT "work_reports_condition" CHECK (condition IS NULL OR condition IN ('Mưa bão','Ngày lễ','Chủ nhật'))
);
--> statement-breakpoint
CREATE TABLE "workers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"company_code" varchar(10),
	"citizen_id" varchar(20) DEFAULT '' NOT NULL,
	"personnel_number" varchar(5) DEFAULT '' NOT NULL,
	"code" varchar(60) NOT NULL,
	"team_code" varchar(20) NOT NULL,
	"pc" integer NOT NULL,
	"name_khmer" text DEFAULT '' NOT NULL,
	"name_latin" text DEFAULT '' NOT NULL,
	"responsible_group" text DEFAULT '' NOT NULL,
	"tapping_regime" varchar(20) DEFAULT 'D3' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "workers_pc_positive" CHECK (pc > 0)
);
--> statement-breakpoint
ALTER TABLE "attendance_entries" ADD CONSTRAINT "attendance_entries_sheet_id_attendance_sheets_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."attendance_sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_entries" ADD CONSTRAINT "attendance_entries_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_sheets" ADD CONSTRAINT "attendance_sheets_team_code_teams_code_fk" FOREIGN KEY ("team_code") REFERENCES "public"."teams"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_sheets" ADD CONSTRAINT "attendance_sheets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_sheets" ADD CONSTRAINT "attendance_sheets_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_note_lines" ADD CONSTRAINT "generated_note_lines_note_id_generated_delivery_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."generated_delivery_notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_note_lines" ADD CONSTRAINT "generated_note_lines_source_slip_id_latex_slips_id_fk" FOREIGN KEY ("source_slip_id") REFERENCES "public"."latex_slips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_note_lines" ADD CONSTRAINT "generated_note_lines_source_line_id_latex_slip_lines_id_fk" FOREIGN KEY ("source_line_id") REFERENCES "public"."latex_slip_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_note_lines" ADD CONSTRAINT "generated_note_lines_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_delivery_notes" ADD CONSTRAINT "generated_delivery_notes_vehicle_code_vehicles_code_fk" FOREIGN KEY ("vehicle_code") REFERENCES "public"."vehicles"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_delivery_notes" ADD CONSTRAINT "generated_delivery_notes_team_code_teams_code_fk" FOREIGN KEY ("team_code") REFERENCES "public"."teams"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_delivery_notes" ADD CONSTRAINT "generated_delivery_notes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_delivery_notes" ADD CONSTRAINT "generated_delivery_notes_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "latex_slip_lines" ADD CONSTRAINT "latex_slip_lines_slip_id_latex_slips_id_fk" FOREIGN KEY ("slip_id") REFERENCES "public"."latex_slips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "latex_slip_lines" ADD CONSTRAINT "latex_slip_lines_worker_id_workers_id_fk" FOREIGN KEY ("worker_id") REFERENCES "public"."workers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "latex_slips" ADD CONSTRAINT "latex_slips_team_code_teams_code_fk" FOREIGN KEY ("team_code") REFERENCES "public"."teams"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "latex_slips" ADD CONSTRAINT "latex_slips_vehicle_code_vehicles_code_fk" FOREIGN KEY ("vehicle_code") REFERENCES "public"."vehicles"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "latex_slips" ADD CONSTRAINT "latex_slips_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "latex_slips" ADD CONSTRAINT "latex_slips_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_code_roles_code_fk" FOREIGN KEY ("role_code") REFERENCES "public"."roles"("code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_code_permissions_code_fk" FOREIGN KEY ("permission_code") REFERENCES "public"."permissions"("code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_conflicts" ADD CONSTRAINT "sync_conflicts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_conflicts" ADD CONSTRAINT "sync_conflicts_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_operations" ADD CONSTRAINT "sync_operations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_company_code_companies_code_fk" FOREIGN KEY ("company_code") REFERENCES "public"."companies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_code_roles_code_fk" FOREIGN KEY ("role_code") REFERENCES "public"."roles"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_team_code_teams_code_fk" FOREIGN KEY ("team_code") REFERENCES "public"."teams"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_reports" ADD CONSTRAINT "work_reports_team_code_teams_code_fk" FOREIGN KEY ("team_code") REFERENCES "public"."teams"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_reports" ADD CONSTRAINT "work_reports_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_reports" ADD CONSTRAINT "work_reports_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workers" ADD CONSTRAINT "workers_company_code_companies_code_fk" FOREIGN KEY ("company_code") REFERENCES "public"."companies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workers" ADD CONSTRAINT "workers_team_code_teams_code_fk" FOREIGN KEY ("team_code") REFERENCES "public"."teams"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workers" ADD CONSTRAINT "workers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workers" ADD CONSTRAINT "workers_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attendance_entries_worker_idx" ON "attendance_entries" USING btree ("worker_id");--> statement-breakpoint
CREATE UNIQUE INDEX "attendance_sheet_uq" ON "attendance_sheets" USING btree ("work_date","work_type",coalesce(team_code, '')) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "attendance_date_idx" ON "attendance_sheets" USING btree ("work_date");--> statement-breakpoint
CREATE INDEX "audit_entity_idx" ON "audit_logs" USING btree ("entity","entity_id");--> statement-breakpoint
CREATE INDEX "audit_at_idx" ON "audit_logs" USING btree ("at");--> statement-breakpoint
CREATE INDEX "gen_lines_note_idx" ON "generated_note_lines" USING btree ("note_id");--> statement-breakpoint
CREATE INDEX "gen_lines_source_line_idx" ON "generated_note_lines" USING btree ("source_line_id");--> statement-breakpoint
CREATE INDEX "gen_lines_source_slip_idx" ON "generated_note_lines" USING btree ("source_slip_id");--> statement-breakpoint
CREATE UNIQUE INDEX "generated_notes_code_uq" ON "generated_delivery_notes" USING btree ("code") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "generated_notes_date_idx" ON "generated_delivery_notes" USING btree ("note_date");--> statement-breakpoint
CREATE INDEX "generated_notes_trip_idx" ON "generated_delivery_notes" USING btree ("note_date","vehicle_code");--> statement-breakpoint
CREATE UNIQUE INDEX "latex_lines_slip_worker_garden_uq" ON "latex_slip_lines" USING btree ("slip_id","worker_id","garden");--> statement-breakpoint
CREATE INDEX "latex_lines_worker_idx" ON "latex_slip_lines" USING btree ("worker_id");--> statement-breakpoint
CREATE UNIQUE INDEX "latex_slips_code_uq" ON "latex_slips" USING btree ("delivery_code") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "latex_slips_date_idx" ON "latex_slips" USING btree ("slip_date");--> statement-breakpoint
CREATE INDEX "latex_slips_team_date_idx" ON "latex_slips" USING btree ("team_code","slip_date");--> statement-breakpoint
CREATE INDEX "latex_slips_trip_idx" ON "latex_slips" USING btree ("slip_date","vehicle_code");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_refresh_hash_uq" ON "sessions" USING btree ("refresh_hash");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sync_changes_entity_idx" ON "sync_changes" USING btree ("entity","entity_id");--> statement-breakpoint
CREATE INDEX "sync_changes_teams_gin" ON "sync_changes" USING gin ("team_codes");--> statement-breakpoint
CREATE INDEX "sync_conflicts_status_idx" ON "sync_conflicts" USING btree ("status","entity");--> statement-breakpoint
CREATE INDEX "sync_ops_entity_idx" ON "sync_operations" USING btree ("entity","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_lower_uq" ON "users" USING btree (lower("username"));--> statement-breakpoint
CREATE UNIQUE INDEX "work_reports_team_date_uq" ON "work_reports" USING btree ("team_code","report_date") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "workers_code_uq" ON "workers" USING btree (lower("code")) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "workers_team_pc_uq" ON "workers" USING btree ("team_code","pc") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "workers_personnel_uq" ON "workers" USING btree ("personnel_number") WHERE deleted_at IS NULL AND personnel_number <> '';