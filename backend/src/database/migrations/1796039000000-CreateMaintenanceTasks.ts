import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMaintenanceTasks1796039000000 implements MigrationInterface {
  name = 'CreateMaintenanceTasks1796039000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."maintenance_status" AS ENUM('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."maintenance_priority" AS ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."maintenance_frequency" AS ENUM('NONE', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY')`,
    );
    await queryRunner.query(
      `CREATE TABLE "maintenance_tasks" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "msp_id" uuid NOT NULL, "organization_id" uuid NOT NULL, "task_number" integer NOT NULL, "code" text NOT NULL, "title" text NOT NULL, "description" text, "status" "public"."maintenance_status" NOT NULL DEFAULT 'SCHEDULED', "priority" "public"."maintenance_priority" NOT NULL DEFAULT 'MEDIUM', "frequency" "public"."maintenance_frequency" NOT NULL DEFAULT 'NONE', "scheduled_at" TIMESTAMP(3) WITH TIME ZONE NOT NULL, "started_at" TIMESTAMP(3) WITH TIME ZONE, "completed_at" TIMESTAMP(3) WITH TIME ZONE, "cancelled_at" TIMESTAMP(3) WITH TIME ZONE, "completion_notes" text, "cancellation_reason" text, "created_by_user_id" uuid NOT NULL, "assigned_to_id" uuid, "asset_id" uuid, "previous_task_id" uuid, "deleted_at" TIMESTAMP(3) WITH TIME ZONE, "created_at" TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_maintenance_tasks_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "FK_maintenance_tasks_msp_id" FOREIGN KEY ("msp_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "FK_maintenance_tasks_organization_id" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "FK_maintenance_tasks_created_by_user_id" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "FK_maintenance_tasks_assigned_to_id" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "FK_maintenance_tasks_asset_id" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "FK_maintenance_tasks_previous_task_id" FOREIGN KEY ("previous_task_id") REFERENCES "maintenance_tasks"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_task_number_check" CHECK ("task_number" >= 1)`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_msp_org_distinct_check" CHECK ("msp_id" <> "organization_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_completed_at_status_check" CHECK (("status" = 'COMPLETED' AND "completed_at" IS NOT NULL) OR ("status" <> 'COMPLETED' AND "completed_at" IS NULL))`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_cancelled_at_status_check" CHECK (("status" = 'CANCELLED' AND "cancelled_at" IS NOT NULL) OR ("status" <> 'CANCELLED' AND "cancelled_at" IS NULL))`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_completion_notes_status_check" CHECK ("status" = 'COMPLETED' OR "completion_notes" IS NULL)`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_cancellation_reason_status_check" CHECK ("status" = 'CANCELLED' OR "cancellation_reason" IS NULL)`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_previous_task_distinct_check" CHECK ("previous_task_id" IS NULL OR "previous_task_id" <> "id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_maintenance_tasks_msp_id_task_number" ON "maintenance_tasks" ("msp_id", "task_number")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_maintenance_tasks_msp_id_code" ON "maintenance_tasks" ("msp_id", "code")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_maintenance_tasks_previous_task_id" ON "maintenance_tasks" ("previous_task_id") WHERE "previous_task_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_maintenance_tasks_msp_id_status" ON "maintenance_tasks" ("msp_id", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_maintenance_tasks_organization_id_status" ON "maintenance_tasks" ("organization_id", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_maintenance_tasks_organization_id_scheduled_at" ON "maintenance_tasks" ("organization_id", "scheduled_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_maintenance_tasks_assigned_to_id" ON "maintenance_tasks" ("assigned_to_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_maintenance_tasks_asset_id" ON "maintenance_tasks" ("asset_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."idx_maintenance_tasks_asset_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_maintenance_tasks_assigned_to_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_maintenance_tasks_organization_id_scheduled_at"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_maintenance_tasks_organization_id_status"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_maintenance_tasks_msp_id_status"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."uq_maintenance_tasks_previous_task_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."uq_maintenance_tasks_msp_id_code"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."uq_maintenance_tasks_msp_id_task_number"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "maintenance_tasks_previous_task_distinct_check"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "maintenance_tasks_cancellation_reason_status_check"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "maintenance_tasks_completion_notes_status_check"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "maintenance_tasks_cancelled_at_status_check"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "maintenance_tasks_completed_at_status_check"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "maintenance_tasks_msp_org_distinct_check"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "maintenance_tasks_task_number_check"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "FK_maintenance_tasks_previous_task_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "FK_maintenance_tasks_asset_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "FK_maintenance_tasks_assigned_to_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "FK_maintenance_tasks_created_by_user_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "FK_maintenance_tasks_organization_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "FK_maintenance_tasks_msp_id"`,
    );
    await queryRunner.query(`DROP TABLE "maintenance_tasks"`);
    await queryRunner.query(`DROP TYPE "public"."maintenance_frequency"`);
    await queryRunner.query(`DROP TYPE "public"."maintenance_priority"`);
    await queryRunner.query(`DROP TYPE "public"."maintenance_status"`);
  }
}
