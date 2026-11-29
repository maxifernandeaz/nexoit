import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTickets1795952600000 implements MigrationInterface {
  name = 'CreateTickets1795952600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."ticket_status" AS ENUM('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT', 'RESOLVED', 'CLOSED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."ticket_priority" AS ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."ticket_category" AS ENUM('HARDWARE', 'SOFTWARE', 'NETWORK', 'ACCESS', 'OTHER')`,
    );
    await queryRunner.query(
      `CREATE TABLE "tickets" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "msp_id" uuid NOT NULL, "organization_id" uuid NOT NULL, "ticket_number" integer NOT NULL, "code" text NOT NULL, "title" text NOT NULL, "description" text NOT NULL, "status" "public"."ticket_status" NOT NULL DEFAULT 'OPEN', "priority" "public"."ticket_priority" NOT NULL DEFAULT 'MEDIUM', "category" "public"."ticket_category" NOT NULL, "created_by_user_id" uuid NOT NULL, "requester_id" uuid, "assigned_to_id" uuid, "asset_id" uuid, "resolved_at" TIMESTAMP(3) WITH TIME ZONE, "closed_at" TIMESTAMP(3) WITH TIME ZONE, "deleted_at" TIMESTAMP(3) WITH TIME ZONE, "created_at" TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_tickets_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "ticket_comments" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "ticket_id" uuid NOT NULL, "organization_id" uuid NOT NULL, "author_user_id" uuid NOT NULL, "body" text NOT NULL, "is_internal" boolean NOT NULL DEFAULT false, "created_at" TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_ticket_comments_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" ADD CONSTRAINT "FK_tickets_msp_id" FOREIGN KEY ("msp_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" ADD CONSTRAINT "FK_tickets_organization_id" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" ADD CONSTRAINT "FK_tickets_created_by_user_id" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" ADD CONSTRAINT "FK_tickets_requester_id" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" ADD CONSTRAINT "FK_tickets_assigned_to_id" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" ADD CONSTRAINT "FK_tickets_asset_id" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ticket_comments" ADD CONSTRAINT "FK_ticket_comments_ticket_id" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ticket_comments" ADD CONSTRAINT "FK_ticket_comments_organization_id" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ticket_comments" ADD CONSTRAINT "FK_ticket_comments_author_user_id" FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" ADD CONSTRAINT "tickets_ticket_number_check" CHECK ("ticket_number" >= 1)`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" ADD CONSTRAINT "tickets_closed_at_status_check" CHECK (("status" = 'CLOSED' AND "closed_at" IS NOT NULL) OR ("status" <> 'CLOSED' AND "closed_at" IS NULL))`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" ADD CONSTRAINT "tickets_msp_org_distinct_check" CHECK ("msp_id" <> "organization_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_tickets_msp_id_ticket_number" ON "tickets" ("msp_id", "ticket_number")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_tickets_msp_id_code" ON "tickets" ("msp_id", "code")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_tickets_msp_id_status" ON "tickets" ("msp_id", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_tickets_organization_id_status" ON "tickets" ("organization_id", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_tickets_organization_id_created_at" ON "tickets" ("organization_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_tickets_assigned_to_id" ON "tickets" ("assigned_to_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_tickets_requester_id" ON "tickets" ("requester_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_tickets_asset_id" ON "tickets" ("asset_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_ticket_comments_ticket_id_created_at" ON "ticket_comments" ("ticket_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_ticket_comments_organization_id" ON "ticket_comments" ("organization_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."idx_ticket_comments_organization_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_ticket_comments_ticket_id_created_at"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_tickets_asset_id"`);
    await queryRunner.query(`DROP INDEX "public"."idx_tickets_requester_id"`);
    await queryRunner.query(`DROP INDEX "public"."idx_tickets_assigned_to_id"`);
    await queryRunner.query(
      `DROP INDEX "public"."idx_tickets_organization_id_created_at"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_tickets_organization_id_status"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_tickets_msp_id_status"`);
    await queryRunner.query(`DROP INDEX "public"."uq_tickets_msp_id_code"`);
    await queryRunner.query(
      `DROP INDEX "public"."uq_tickets_msp_id_ticket_number"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" DROP CONSTRAINT "tickets_msp_org_distinct_check"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" DROP CONSTRAINT "tickets_closed_at_status_check"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" DROP CONSTRAINT "tickets_ticket_number_check"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ticket_comments" DROP CONSTRAINT "FK_ticket_comments_author_user_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ticket_comments" DROP CONSTRAINT "FK_ticket_comments_organization_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ticket_comments" DROP CONSTRAINT "FK_ticket_comments_ticket_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" DROP CONSTRAINT "FK_tickets_asset_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" DROP CONSTRAINT "FK_tickets_assigned_to_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" DROP CONSTRAINT "FK_tickets_requester_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" DROP CONSTRAINT "FK_tickets_created_by_user_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" DROP CONSTRAINT "FK_tickets_organization_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" DROP CONSTRAINT "FK_tickets_msp_id"`,
    );
    await queryRunner.query(`DROP TABLE "ticket_comments"`);
    await queryRunner.query(`DROP TABLE "tickets"`);
    await queryRunner.query(`DROP TYPE "public"."ticket_category"`);
    await queryRunner.query(`DROP TYPE "public"."ticket_priority"`);
    await queryRunner.query(`DROP TYPE "public"."ticket_status"`);
  }
}
