import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAssets1795866200000 implements MigrationInterface {
  name = 'CreateAssets1795866200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."asset_category" AS ENUM('WORKSTATION', 'LAPTOP', 'SERVER', 'NETWORK', 'PRINTER', 'PERIPHERAL', 'MOBILE', 'OTHER')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."asset_status" AS ENUM('ACTIVE', 'IN_STOCK', 'IN_MAINTENANCE', 'RETIRED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "assets" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "organization_id" uuid NOT NULL, "assigned_user_id" uuid, "name" text NOT NULL, "asset_tag" text, "category" "public"."asset_category" NOT NULL, "status" "public"."asset_status" NOT NULL DEFAULT 'ACTIVE', "brand" text, "model" text, "serial_number" text, "location" text, "notes" text, "specifications" jsonb, "deleted_at" TIMESTAMP(3) WITH TIME ZONE, "created_at" TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_assets_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "assets" ADD CONSTRAINT "FK_assets_organization_id" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assets" ADD CONSTRAINT "FK_assets_assigned_user_id" FOREIGN KEY ("assigned_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assets" ADD CONSTRAINT "assets_status_assigned_user_check" CHECK (("status" IN ('ACTIVE', 'IN_MAINTENANCE')) OR ("assigned_user_id" IS NULL))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_assets_organization_id_asset_tag" ON "assets" ("organization_id", "asset_tag") WHERE "deleted_at" IS NULL AND "asset_tag" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_assets_organization_id" ON "assets" ("organization_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_assets_assigned_user_id" ON "assets" ("assigned_user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_assets_organization_id_status" ON "assets" ("organization_id", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_assets_organization_id_category" ON "assets" ("organization_id", "category")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_assets_organization_id_created_at" ON "assets" ("organization_id", "created_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."idx_assets_organization_id_created_at"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_assets_organization_id_category"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_assets_organization_id_status"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_assets_assigned_user_id"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_assets_organization_id"`);
    await queryRunner.query(
      `DROP INDEX "public"."uq_assets_organization_id_asset_tag"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assets" DROP CONSTRAINT "assets_status_assigned_user_check"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assets" DROP CONSTRAINT "FK_assets_assigned_user_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assets" DROP CONSTRAINT "FK_assets_organization_id"`,
    );
    await queryRunner.query(`DROP TABLE "assets"`);
    await queryRunner.query(`DROP TYPE "public"."asset_status"`);
    await queryRunner.query(`DROP TYPE "public"."asset_category"`);
  }
}
