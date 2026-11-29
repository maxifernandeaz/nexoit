import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuditLogsQueryIndexes1796125400000 implements MigrationInterface {
  name = 'AddAuditLogsQueryIndexes1796125400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "idx_audit_logs_org_created_id" ON "audit_logs" ("organization_id", "created_at" DESC, "id" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_audit_logs_created_id" ON "audit_logs" ("created_at" DESC, "id" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_audit_logs_action_created_id" ON "audit_logs" ("action", "created_at" DESC, "id" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_audit_logs_entity_created_id" ON "audit_logs" ("entity_type", "entity_id", "created_at" DESC, "id" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_audit_logs_actor_created_id" ON "audit_logs" ("actor_user_id", "created_at" DESC, "id" DESC)`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_audit_logs_organization_id_created_at"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_audit_logs_actor_user_id_created_at"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "idx_audit_logs_actor_user_id_created_at" ON "audit_logs" ("actor_user_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_audit_logs_organization_id_created_at" ON "audit_logs" ("organization_id", "created_at")`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_audit_logs_actor_created_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_audit_logs_entity_created_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_audit_logs_action_created_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_audit_logs_created_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_audit_logs_org_created_id"`,
    );
  }
}
