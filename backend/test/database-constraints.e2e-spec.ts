import { randomUUID } from 'node:crypto';
import 'reflect-metadata';
import { DataSource, QueryFailedError, type QueryRunner } from 'typeorm';
import dataSource from '../src/database/data-source.js';
import {
  AssetCategory,
  AssetStatus,
  OrganizationType,
  Role,
} from '../src/database/entities/enums.js';

interface PostgresDriverError {
  code?: string;
  constraint?: string;
}

describe('Restricciones de base de datos (e2e)', () => {
  let ds: DataSource;

  beforeAll(async () => {
    ds = dataSource;
    if (!ds.isInitialized) {
      await ds.initialize();
    }
  });

  afterAll(async () => {
    if (ds.isInitialized) {
      await ds.destroy();
    }
  });

  it('rechaza un User con platform_role distinto de PLATFORM_ADMIN con SQLSTATE 23514', async () => {
    const email = `invalid-role-${Date.now()}@example.test`;
    const queryRunner = ds.createQueryRunner();

    await queryRunner.connect();
    await queryRunner.startTransaction();

    let caught: unknown;

    try {
      await queryRunner.manager.query(
        `INSERT INTO "users" ("email", "password_hash", "full_name", "platform_role")
         VALUES ($1, $2, $3, $4)`,
        [email, 'hash', 'Invalid Role', Role.MSP_ADMIN],
      );
    } catch (error) {
      caught = error;
    } finally {
      await queryRunner.rollbackTransaction();
      await queryRunner.release();
    }

    expect(caught).toBeInstanceOf(QueryFailedError);

    const driverError = (caught as QueryFailedError)
      .driverError as PostgresDriverError;
    expect(driverError.code).toBe('23514');
    expect(driverError.constraint).toBe('users_platform_role_check');

    const persisted: unknown[] = await ds.query(
      `SELECT 1 FROM "users" WHERE "email" = $1`,
      [email],
    );
    expect(persisted).toHaveLength(0);
  });

  async function seedOrgAndUserInTx(queryRunner: QueryRunner): Promise<{
    mspId: string;
    clientId: string;
    userId: string;
  }> {
    const mspId = randomUUID();
    const clientId = randomUUID();
    const userId = randomUUID();

    await queryRunner.manager.query(
      `INSERT INTO "organizations" ("id", "name", "slug", "type")
       VALUES ($1, $2, $3, $4)`,
      [mspId, 'MSP Constraint Test', `msp-ct-${mspId.slice(0, 8)}`, OrganizationType.MSP],
    );
    await queryRunner.manager.query(
      `INSERT INTO "organizations" ("id", "name", "slug", "type", "msp_id")
       VALUES ($1, $2, $3, $4, $5)`,
      [
        clientId,
        'Client Constraint Test',
        `client-ct-${clientId.slice(0, 8)}`,
        OrganizationType.CLIENT,
        mspId,
      ],
    );
    await queryRunner.manager.query(
      `INSERT INTO "users" ("id", "email", "password_hash", "full_name")
       VALUES ($1, $2, $3, $4)`,
      [userId, `asset-ct-${userId.slice(0, 8)}@example.test`, 'hash', 'Asset Constraint User'],
    );

    return { mspId, clientId, userId };
  }

  async function runSavepointExpectingFailure(
    queryRunner: QueryRunner,
    savepointName: string,
    fn: () => Promise<void>,
  ): Promise<PostgresDriverError> {
    await queryRunner.manager.query(`SAVEPOINT ${savepointName}`);
    let caught: unknown;
    try {
      await fn();
    } catch (error) {
      caught = error;
    } finally {
      await queryRunner.manager.query(`ROLLBACK TO SAVEPOINT ${savepointName}`);
    }

    expect(caught).toBeInstanceOf(QueryFailedError);
    return (caught as QueryFailedError).driverError as PostgresDriverError;
  }

  it('valida CHECK assets_status_assigned_user_check (23514) en INSERT y UPDATE', async () => {
    const queryRunner = ds.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const { clientId, userId } = await seedOrgAndUserInTx(queryRunner);

      const inStockErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_in_stock_insert',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "assets" ("organization_id", "assigned_user_id", "name", "category", "status")
             VALUES ($1, $2, $3, $4, $5)`,
            [clientId, userId, 'Laptop Stock', AssetCategory.LAPTOP, AssetStatus.IN_STOCK],
          );
        },
      );
      expect(inStockErr.code).toBe('23514');
      expect(inStockErr.constraint).toBe('assets_status_assigned_user_check');

      const retiredErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_retired_insert',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "assets" ("organization_id", "assigned_user_id", "name", "category", "status")
             VALUES ($1, $2, $3, $4, $5)`,
            [clientId, userId, 'Laptop Retired', AssetCategory.LAPTOP, AssetStatus.RETIRED],
          );
        },
      );
      expect(retiredErr.code).toBe('23514');
      expect(retiredErr.constraint).toBe('assets_status_assigned_user_check');

      const activeId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "assets" ("id", "organization_id", "assigned_user_id", "name", "category", "status")
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [activeId, clientId, userId, 'Laptop Active', AssetCategory.LAPTOP, AssetStatus.ACTIVE],
      );

      const updateErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_update_to_in_stock',
        async () => {
          await queryRunner.manager.query(
            `UPDATE "assets" SET "status" = $1 WHERE "id" = $2`,
            [AssetStatus.IN_STOCK, activeId],
          );
        },
      );
      expect(updateErr.code).toBe('23514');
      expect(updateErr.constraint).toBe('assets_status_assigned_user_check');
    } finally {
      await queryRunner.rollbackTransaction();
      await queryRunner.release();
    }
  });

  it('valida índice único parcial uq_assets_organization_id_asset_tag (23505) y reutilización tras deleted_at', async () => {
    const queryRunner = ds.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const { clientId } = await seedOrgAndUserInTx(queryRunner);
      const firstId = randomUUID();

      await queryRunner.manager.query(
        `INSERT INTO "assets" ("id", "organization_id", "name", "asset_tag", "category", "status")
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [firstId, clientId, 'Notebook 1', 'NB-001', AssetCategory.LAPTOP, AssetStatus.IN_STOCK],
      );

      const dupErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_dup_asset_tag',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "assets" ("organization_id", "name", "asset_tag", "category", "status")
             VALUES ($1, $2, $3, $4, $5)`,
            [clientId, 'Notebook 2', 'NB-001', AssetCategory.LAPTOP, AssetStatus.IN_STOCK],
          );
        },
      );
      expect(dupErr.code).toBe('23505');
      expect(dupErr.constraint).toBe('uq_assets_organization_id_asset_tag');

      // Múltiples asset_tag NULL permitidos en la misma organización
      await queryRunner.manager.query(
        `INSERT INTO "assets" ("organization_id", "name", "asset_tag", "category", "status")
         VALUES ($1, $2, NULL, $3, $4), ($1, $5, NULL, $3, $4)`,
        [clientId, 'Sin Tag 1', AssetCategory.OTHER, AssetStatus.IN_STOCK, 'Sin Tag 2'],
      );

      // Baja lógica permite reutilizar el mismo asset_tag en la misma organización
      await queryRunner.manager.query(
        `UPDATE "assets" SET "deleted_at" = NOW() WHERE "id" = $1`,
        [firstId],
      );

      const reusedId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "assets" ("id", "organization_id", "name", "asset_tag", "category", "status")
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [reusedId, clientId, 'Notebook Reutilizada', 'NB-001', AssetCategory.LAPTOP, AssetStatus.IN_STOCK],
      );

      const rows = (await queryRunner.manager.query(
        `SELECT "id" FROM "assets" WHERE "id" = $1 AND "deleted_at" IS NULL`,
        [reusedId],
      )) as Array<{ id: string }>;
      expect(rows).toHaveLength(1);
    } finally {
      await queryRunner.rollbackTransaction();
      await queryRunner.release();
    }
  });

  it('valida FKs ON DELETE RESTRICT (23503) hacia organizations y users', async () => {
    const queryRunner = ds.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const { clientId, userId } = await seedOrgAndUserInTx(queryRunner);

      await queryRunner.manager.query(
        `INSERT INTO "assets" ("organization_id", "assigned_user_id", "name", "category", "status")
         VALUES ($1, $2, $3, $4, $5)`,
        [clientId, userId, 'Workstation FK', AssetCategory.WORKSTATION, AssetStatus.ACTIVE],
      );

      const orgRestrictErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_delete_org',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "organizations" WHERE "id" = $1`,
            [clientId],
          );
        },
      );
      expect(orgRestrictErr.code).toBe('23503');
      expect(orgRestrictErr.constraint).toBe('FK_assets_organization_id');

      const userRestrictErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_delete_user',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "users" WHERE "id" = $1`,
            [userId],
          );
        },
      );
      expect(userRestrictErr.code).toBe('23503');
      expect(userRestrictErr.constraint).toBe('FK_assets_assigned_user_id');
    } finally {
      await queryRunner.rollbackTransaction();
      await queryRunner.release();
    }
  });
});
