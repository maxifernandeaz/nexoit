import { randomUUID } from 'node:crypto';
import 'reflect-metadata';
import { DataSource, QueryFailedError, type QueryRunner } from 'typeorm';
import dataSource from '../src/database/data-source.js';
import {
  AssetCategory,
  AssetStatus,
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
  OrganizationType,
  Role,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../src/database/entities/enums.js';

interface PostgresDriverError {
  code?: string;
  constraint?: string;
}

interface ForeignKeyCatalogRow {
  conname: string;
  contype: string;
  confdeltype: string;
  es_tabla: boolean;
  referencia_organizations: boolean;
  definicion: string;
}

interface IncomingReferenceColumn {
  tabla: string;
  columna: string;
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
      [
        mspId,
        'MSP Constraint Test',
        `msp-ct-${mspId.slice(0, 8)}`,
        OrganizationType.MSP,
      ],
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
      [
        userId,
        `asset-ct-${userId.slice(0, 8)}@example.test`,
        'hash',
        'Asset Constraint User',
      ],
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

  async function assertMspRestrictForeignKey(
    queryRunner: QueryRunner,
    tableName: string,
    constraintName: string,
  ): Promise<void> {
    const rows = (await queryRunner.manager.query(
      `SELECT c.conname, c.contype, c.confdeltype,
              (c.conrelid = to_regclass($2)) AS es_tabla,
              (c.confrelid = to_regclass('public.organizations')) AS referencia_organizations,
              pg_get_constraintdef(c.oid) AS definicion
       FROM pg_constraint c
       WHERE c.conname = $1
         AND c.conrelid = to_regclass($2)`,
      [constraintName, `public.${tableName}`],
    )) as ForeignKeyCatalogRow[];

    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.conname).toBe(constraintName);
    expect(row.contype).toBe('f');
    expect(row.confdeltype).toBe('r');
    expect(row.es_tabla).toBe(true);
    expect(row.referencia_organizations).toBe(true);
    expect(row.definicion).toContain('msp_id');
    expect(row.definicion).toContain('ON DELETE RESTRICT');
  }

  async function assertOnlyExpectedIncomingReference(
    queryRunner: QueryRunner,
    mspId: string,
    expected: IncomingReferenceColumn,
  ): Promise<void> {
    const columns = (await queryRunner.manager.query(
      `SELECT cls.relname AS tabla, a.attname AS columna
       FROM pg_constraint c
       JOIN pg_class cls ON cls.oid = c.conrelid
       JOIN pg_namespace ns ON ns.oid = cls.relnamespace
       CROSS JOIN LATERAL unnest(c.conkey) AS k(attnum)
       JOIN pg_attribute a
         ON a.attrelid = c.conrelid AND a.attnum = k.attnum
       WHERE c.contype = 'f'
         AND c.confrelid = to_regclass('public.organizations')
         AND ns.nspname = 'public'`,
    )) as IncomingReferenceColumn[];

    for (const col of columns) {
      const quotedTable = `"${col.tabla.replace(/"/g, '""')}"`;
      const quotedColumn = `"${col.columna.replace(/"/g, '""')}"`;
      const rows = (await queryRunner.manager.query(
        `SELECT 1 FROM "public".${quotedTable} WHERE ${quotedColumn} = $1`,
        [mspId],
      )) as unknown[];

      if (col.tabla === expected.tabla && col.columna === expected.columna) {
        expect(rows).toHaveLength(1);
      } else {
        expect(rows).toHaveLength(0);
      }
    }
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
            [
              clientId,
              userId,
              'Laptop Stock',
              AssetCategory.LAPTOP,
              AssetStatus.IN_STOCK,
            ],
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
            [
              clientId,
              userId,
              'Laptop Retired',
              AssetCategory.LAPTOP,
              AssetStatus.RETIRED,
            ],
          );
        },
      );
      expect(retiredErr.code).toBe('23514');
      expect(retiredErr.constraint).toBe('assets_status_assigned_user_check');

      const activeId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "assets" ("id", "organization_id", "assigned_user_id", "name", "category", "status")
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          activeId,
          clientId,
          userId,
          'Laptop Active',
          AssetCategory.LAPTOP,
          AssetStatus.ACTIVE,
        ],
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
        [
          firstId,
          clientId,
          'Notebook 1',
          'NB-001',
          AssetCategory.LAPTOP,
          AssetStatus.IN_STOCK,
        ],
      );

      const dupErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_dup_asset_tag',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "assets" ("organization_id", "name", "asset_tag", "category", "status")
             VALUES ($1, $2, $3, $4, $5)`,
            [
              clientId,
              'Notebook 2',
              'NB-001',
              AssetCategory.LAPTOP,
              AssetStatus.IN_STOCK,
            ],
          );
        },
      );
      expect(dupErr.code).toBe('23505');
      expect(dupErr.constraint).toBe('uq_assets_organization_id_asset_tag');

      // Múltiples asset_tag NULL permitidos en la misma organización
      await queryRunner.manager.query(
        `INSERT INTO "assets" ("organization_id", "name", "asset_tag", "category", "status")
         VALUES ($1, $2, NULL, $3, $4), ($1, $5, NULL, $3, $4)`,
        [
          clientId,
          'Sin Tag 1',
          AssetCategory.OTHER,
          AssetStatus.IN_STOCK,
          'Sin Tag 2',
        ],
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
        [
          reusedId,
          clientId,
          'Notebook Reutilizada',
          'NB-001',
          AssetCategory.LAPTOP,
          AssetStatus.IN_STOCK,
        ],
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
        [
          clientId,
          userId,
          'Workstation FK',
          AssetCategory.WORKSTATION,
          AssetStatus.ACTIVE,
        ],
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

  it('valida CHECKs tickets_ticket_number_check, tickets_closed_at_status_check y tickets_msp_org_distinct_check (23514)', async () => {
    const queryRunner = ds.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const { mspId, clientId, userId } = await seedOrgAndUserInTx(queryRunner);

      const ticketNumZeroErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_ticket_num_zero',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "tickets" ("msp_id", "organization_id", "ticket_number", "code", "title", "description", "status", "priority", "category", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
              mspId,
              clientId,
              0,
              'TKT-0000',
              'Ticket inválido',
              'Número cero',
              TicketStatus.OPEN,
              TicketPriority.MEDIUM,
              TicketCategory.OTHER,
              userId,
            ],
          );
        },
      );
      expect(ticketNumZeroErr.code).toBe('23514');
      expect(ticketNumZeroErr.constraint).toBe('tickets_ticket_number_check');

      const closedWithoutAtErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_ticket_closed_without_at',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "tickets" ("msp_id", "organization_id", "ticket_number", "code", "title", "description", "status", "priority", "category", "created_by_user_id", "closed_at")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULL)`,
            [
              mspId,
              clientId,
              1,
              'TKT-0001',
              'Cerrado sin fecha',
              'Debe fallar CHECK',
              TicketStatus.CLOSED,
              TicketPriority.MEDIUM,
              TicketCategory.SOFTWARE,
              userId,
            ],
          );
        },
      );
      expect(closedWithoutAtErr.code).toBe('23514');
      expect(closedWithoutAtErr.constraint).toBe(
        'tickets_closed_at_status_check',
      );

      const openWithClosedAtErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_ticket_open_with_closed_at',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "tickets" ("msp_id", "organization_id", "ticket_number", "code", "title", "description", "status", "priority", "category", "created_by_user_id", "closed_at")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())`,
            [
              mspId,
              clientId,
              2,
              'TKT-0002',
              'Abierto con closed_at',
              'Debe fallar CHECK',
              TicketStatus.OPEN,
              TicketPriority.LOW,
              TicketCategory.HARDWARE,
              userId,
            ],
          );
        },
      );
      expect(openWithClosedAtErr.code).toBe('23514');
      expect(openWithClosedAtErr.constraint).toBe(
        'tickets_closed_at_status_check',
      );

      const sameOrgErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_ticket_same_msp_org',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "tickets" ("msp_id", "organization_id", "ticket_number", "code", "title", "description", "status", "priority", "category", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
              mspId,
              mspId,
              3,
              'TKT-0003',
              'Ticket sobre MSP',
              'Debe fallar CHECK msp <> org',
              TicketStatus.OPEN,
              TicketPriority.HIGH,
              TicketCategory.NETWORK,
              userId,
            ],
          );
        },
      );
      expect(sameOrgErr.code).toBe('23514');
      expect(sameOrgErr.constraint).toBe('tickets_msp_org_distinct_check');
    } finally {
      await queryRunner.rollbackTransaction();
      await queryRunner.release();
    }
  });

  it('valida índices únicos uq_tickets_msp_id_ticket_number y uq_tickets_msp_id_code (23505) incluso tras deleted_at y entre MSPs distintas', async () => {
    const queryRunner = ds.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const { mspId, clientId, userId } = await seedOrgAndUserInTx(queryRunner);

      const msp2Id = randomUUID();
      const client2Id = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "organizations" ("id", "name", "slug", "type")
         VALUES ($1, $2, $3, $4)`,
        [
          msp2Id,
          'MSP 2 Constraint',
          `msp2-ct-${msp2Id.slice(0, 8)}`,
          OrganizationType.MSP,
        ],
      );
      await queryRunner.manager.query(
        `INSERT INTO "organizations" ("id", "name", "slug", "type", "msp_id")
         VALUES ($1, $2, $3, $4, $5)`,
        [
          client2Id,
          'Client 2 Constraint',
          `client2-ct-${client2Id.slice(0, 8)}`,
          OrganizationType.CLIENT,
          msp2Id,
        ],
      );

      const firstTicketId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "tickets" ("id", "msp_id", "organization_id", "ticket_number", "code", "title", "description", "status", "priority", "category", "created_by_user_id")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          firstTicketId,
          mspId,
          clientId,
          1,
          'TKT-0001',
          'Ticket 1',
          'Original',
          TicketStatus.OPEN,
          TicketPriority.MEDIUM,
          TicketCategory.OTHER,
          userId,
        ],
      );

      // Baja lógica NO libera ticket_number ni code dentro de la misma MSP
      await queryRunner.manager.query(
        `UPDATE "tickets" SET "deleted_at" = NOW() WHERE "id" = $1`,
        [firstTicketId],
      );

      const dupNumberErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_dup_ticket_number',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "tickets" ("msp_id", "organization_id", "ticket_number", "code", "title", "description", "status", "priority", "category", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
              mspId,
              clientId,
              1,
              'TKT-9999',
              'Ticket dup number',
              'No debe reutilizar número',
              TicketStatus.OPEN,
              TicketPriority.MEDIUM,
              TicketCategory.OTHER,
              userId,
            ],
          );
        },
      );
      expect(dupNumberErr.code).toBe('23505');
      expect(dupNumberErr.constraint).toBe('uq_tickets_msp_id_ticket_number');

      const dupCodeErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_dup_ticket_code',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "tickets" ("msp_id", "organization_id", "ticket_number", "code", "title", "description", "status", "priority", "category", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
              mspId,
              clientId,
              2,
              'TKT-0001',
              'Ticket dup code',
              'No debe reutilizar código',
              TicketStatus.OPEN,
              TicketPriority.MEDIUM,
              TicketCategory.OTHER,
              userId,
            ],
          );
        },
      );
      expect(dupCodeErr.code).toBe('23505');
      expect(dupCodeErr.constraint).toBe('uq_tickets_msp_id_code');

      // Otra MSP sí puede usar ticket_number = 1 y code = 'TKT-0001'
      await queryRunner.manager.query(
        `INSERT INTO "tickets" ("msp_id", "organization_id", "ticket_number", "code", "title", "description", "status", "priority", "category", "created_by_user_id")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          msp2Id,
          client2Id,
          1,
          'TKT-0001',
          'Ticket MSP 2',
          'Independiente por MSP',
          TicketStatus.OPEN,
          TicketPriority.MEDIUM,
          TicketCategory.OTHER,
          userId,
        ],
      );
    } finally {
      await queryRunner.rollbackTransaction();
      await queryRunner.release();
    }
  });

  it('valida FKs ON DELETE RESTRICT (23503) en tickets y ticket_comments', async () => {
    const queryRunner = ds.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const { mspId, clientId, userId } = await seedOrgAndUserInTx(queryRunner);

      const requesterId = randomUUID();
      const technicianId = randomUUID();
      const authorId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "users" ("id", "email", "password_hash", "full_name")
         VALUES
           ($1, $2, 'hash', 'Requester FK'),
           ($3, $4, 'hash', 'Tech FK'),
           ($5, $6, 'hash', 'Author FK')`,
        [
          requesterId,
          `req-${requesterId.slice(0, 8)}@example.test`,
          technicianId,
          `tech-${technicianId.slice(0, 8)}@example.test`,
          authorId,
          `auth-${authorId.slice(0, 8)}@example.test`,
        ],
      );

      const assetId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "assets" ("id", "organization_id", "name", "category", "status")
         VALUES ($1, $2, $3, $4, $5)`,
        [
          assetId,
          clientId,
          'Server FK',
          AssetCategory.SERVER,
          AssetStatus.IN_STOCK,
        ],
      );

      const ticketId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "tickets" ("id", "msp_id", "organization_id", "ticket_number", "code", "title", "description", "status", "priority", "category", "created_by_user_id", "requester_id", "assigned_to_id", "asset_id")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          ticketId,
          mspId,
          clientId,
          1,
          'TKT-0001',
          'Ticket FK',
          'Verificar ON DELETE RESTRICT',
          TicketStatus.IN_PROGRESS,
          TicketPriority.HIGH,
          TicketCategory.HARDWARE,
          userId,
          requesterId,
          technicianId,
          assetId,
        ],
      );

      await queryRunner.manager.query(
        `INSERT INTO "ticket_comments" ("ticket_id", "organization_id", "author_user_id", "body", "is_internal")
         VALUES ($1, $2, $3, $4, false)`,
        [ticketId, clientId, authorId, 'Comentario FK'],
      );

      const commentAuthorErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_del_comment_author',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "users" WHERE "id" = $1`,
            [authorId],
          );
        },
      );
      expect(commentAuthorErr.code).toBe('23503');
      expect(commentAuthorErr.constraint).toBe(
        'FK_ticket_comments_author_user_id',
      );

      const commentTicketErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_del_comment_ticket',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "tickets" WHERE "id" = $1`,
            [ticketId],
          );
        },
      );
      expect(commentTicketErr.code).toBe('23503');
      expect(commentTicketErr.constraint).toBe('FK_ticket_comments_ticket_id');

      const assetErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_del_ticket_asset',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "assets" WHERE "id" = $1`,
            [assetId],
          );
        },
      );
      expect(assetErr.code).toBe('23503');
      expect(assetErr.constraint).toBe('FK_tickets_asset_id');

      const requesterErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_del_ticket_requester',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "users" WHERE "id" = $1`,
            [requesterId],
          );
        },
      );
      expect(requesterErr.code).toBe('23503');
      expect(requesterErr.constraint).toBe('FK_tickets_requester_id');

      const technicianErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_del_ticket_tech',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "users" WHERE "id" = $1`,
            [technicianId],
          );
        },
      );
      expect(technicianErr.code).toBe('23503');
      expect(technicianErr.constraint).toBe('FK_tickets_assigned_to_id');

      const creatorErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_del_ticket_creator',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "users" WHERE "id" = $1`,
            [userId],
          );
        },
      );
      expect(creatorErr.code).toBe('23503');
      expect(creatorErr.constraint).toBe('FK_tickets_created_by_user_id');

      // Eliminamos el comentario y el activo asociados para aislar FK_tickets_organization_id y FK_tickets_msp_id
      await queryRunner.manager.query(
        `DELETE FROM "ticket_comments" WHERE "ticket_id" = $1`,
        [ticketId],
      );
      await queryRunner.manager.query(
        `UPDATE "tickets" SET "asset_id" = NULL WHERE "id" = $1`,
        [ticketId],
      );
      await queryRunner.manager.query(`DELETE FROM "assets" WHERE "id" = $1`, [
        assetId,
      ]);

      const clientOrgErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_del_ticket_client',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "organizations" WHERE "id" = $1`,
            [clientId],
          );
        },
      );
      expect(clientOrgErr.code).toBe('23503');
      expect(clientOrgErr.constraint).toBe('FK_tickets_organization_id');

      // Aislamos FK_tickets_msp_id: eliminamos el ticket y el CLIENT dependiente
      // para que organizations.msp_id no interfiera en el DELETE del MSP bajo prueba.
      await queryRunner.manager.query(`DELETE FROM "tickets" WHERE "id" = $1`, [
        ticketId,
      ]);
      await queryRunner.manager.query(
        `DELETE FROM "organizations" WHERE "id" = $1`,
        [clientId],
      );

      const mspBId = randomUUID();
      const clientBId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "organizations" ("id", "name", "slug", "type")
         VALUES ($1, $2, $3, $4)`,
        [
          mspBId,
          'MSP B Ticket FK',
          `mspb-ticket-${mspBId.slice(0, 8)}`,
          OrganizationType.MSP,
        ],
      );
      await queryRunner.manager.query(
        `INSERT INTO "organizations" ("id", "name", "slug", "type", "msp_id")
         VALUES ($1, $2, $3, $4, $5)`,
        [
          clientBId,
          'Client B Ticket FK',
          `clientb-ticket-${clientBId.slice(0, 8)}`,
          OrganizationType.CLIENT,
          mspBId,
        ],
      );

      const isolatedTicketId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "tickets" ("id", "msp_id", "organization_id", "ticket_number", "code", "title", "description", "status", "priority", "category", "created_by_user_id")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          isolatedTicketId,
          mspId,
          clientBId,
          1,
          'TKT-0001',
          'Ticket FK MSP aislado',
          'Aislar FK_tickets_msp_id',
          TicketStatus.OPEN,
          TicketPriority.MEDIUM,
          TicketCategory.OTHER,
          userId,
        ],
      );

      await assertMspRestrictForeignKey(
        queryRunner,
        'tickets',
        'FK_tickets_msp_id',
      );
      await assertOnlyExpectedIncomingReference(queryRunner, mspId, {
        tabla: 'tickets',
        columna: 'msp_id',
      });

      const mspOrgErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_del_ticket_msp',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "organizations" WHERE "id" = $1`,
            [mspId],
          );
        },
      );
      expect(mspOrgErr.code).toBe('23503');
      expect(mspOrgErr.constraint).toBe('FK_tickets_msp_id');
    } finally {
      await queryRunner.rollbackTransaction();
      await queryRunner.release();
    }
  });

  it('valida los 7 CHECKs de maintenance_tasks (23514)', async () => {
    const queryRunner = ds.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const { mspId, clientId, userId } = await seedOrgAndUserInTx(queryRunner);

      const taskNumZeroErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_mnt_num_zero',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "maintenance_tasks" ("msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9)`,
            [
              mspId,
              clientId,
              0,
              'MNT-0000',
              'Tarea inválida',
              MaintenanceStatus.SCHEDULED,
              MaintenancePriority.MEDIUM,
              MaintenanceFrequency.NONE,
              userId,
            ],
          );
        },
      );
      expect(taskNumZeroErr.code).toBe('23514');
      expect(taskNumZeroErr.constraint).toBe(
        'maintenance_tasks_task_number_check',
      );

      const sameMspOrgErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_mnt_same_msp_org',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "maintenance_tasks" ("msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9)`,
            [
              mspId,
              mspId,
              1,
              'MNT-0001',
              'Tarea sobre MSP',
              MaintenanceStatus.SCHEDULED,
              MaintenancePriority.MEDIUM,
              MaintenanceFrequency.NONE,
              userId,
            ],
          );
        },
      );
      expect(sameMspOrgErr.code).toBe('23514');
      expect(sameMspOrgErr.constraint).toBe(
        'maintenance_tasks_msp_org_distinct_check',
      );

      const completedWithoutAtErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_mnt_completed_without_at',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "maintenance_tasks" ("msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "completed_at", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NULL, $9)`,
            [
              mspId,
              clientId,
              2,
              'MNT-0002',
              'Completada sin fecha',
              MaintenanceStatus.COMPLETED,
              MaintenancePriority.MEDIUM,
              MaintenanceFrequency.NONE,
              userId,
            ],
          );
        },
      );
      expect(completedWithoutAtErr.code).toBe('23514');
      expect(completedWithoutAtErr.constraint).toBe(
        'maintenance_tasks_completed_at_status_check',
      );

      const scheduledWithCompletedAtErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_mnt_scheduled_with_completed_at',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "maintenance_tasks" ("msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "completed_at", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW(), $9)`,
            [
              mspId,
              clientId,
              3,
              'MNT-0003',
              'Programada con completed_at',
              MaintenanceStatus.SCHEDULED,
              MaintenancePriority.MEDIUM,
              MaintenanceFrequency.NONE,
              userId,
            ],
          );
        },
      );
      expect(scheduledWithCompletedAtErr.code).toBe('23514');
      expect(scheduledWithCompletedAtErr.constraint).toBe(
        'maintenance_tasks_completed_at_status_check',
      );

      const cancelledWithoutAtErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_mnt_cancelled_without_at',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "maintenance_tasks" ("msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "cancelled_at", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NULL, $9)`,
            [
              mspId,
              clientId,
              4,
              'MNT-0004',
              'Cancelada sin fecha',
              MaintenanceStatus.CANCELLED,
              MaintenancePriority.MEDIUM,
              MaintenanceFrequency.NONE,
              userId,
            ],
          );
        },
      );
      expect(cancelledWithoutAtErr.code).toBe('23514');
      expect(cancelledWithoutAtErr.constraint).toBe(
        'maintenance_tasks_cancelled_at_status_check',
      );

      const scheduledWithCancelledAtErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_mnt_scheduled_with_cancelled_at',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "maintenance_tasks" ("msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "cancelled_at", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW(), $9)`,
            [
              mspId,
              clientId,
              5,
              'MNT-0005',
              'Programada con cancelled_at',
              MaintenanceStatus.SCHEDULED,
              MaintenancePriority.MEDIUM,
              MaintenanceFrequency.NONE,
              userId,
            ],
          );
        },
      );
      expect(scheduledWithCancelledAtErr.code).toBe('23514');
      expect(scheduledWithCancelledAtErr.constraint).toBe(
        'maintenance_tasks_cancelled_at_status_check',
      );

      const notesOnNonCompletedErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_mnt_notes_non_completed',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "maintenance_tasks" ("msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "completion_notes", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9, $10)`,
            [
              mspId,
              clientId,
              6,
              'MNT-0006',
              'Notas sin completar',
              MaintenanceStatus.IN_PROGRESS,
              MaintenancePriority.HIGH,
              MaintenanceFrequency.NONE,
              'Nota inválida',
              userId,
            ],
          );
        },
      );
      expect(notesOnNonCompletedErr.code).toBe('23514');
      expect(notesOnNonCompletedErr.constraint).toBe(
        'maintenance_tasks_completion_notes_status_check',
      );

      const reasonOnNonCancelledErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_mnt_reason_non_cancelled',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "maintenance_tasks" ("msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "completed_at", "cancellation_reason", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW(), $9, $10)`,
            [
              mspId,
              clientId,
              7,
              'MNT-0007',
              'Motivo en completada',
              MaintenanceStatus.COMPLETED,
              MaintenancePriority.HIGH,
              MaintenanceFrequency.NONE,
              'Motivo inválido',
              userId,
            ],
          );
        },
      );
      expect(reasonOnNonCancelledErr.code).toBe('23514');
      expect(reasonOnNonCancelledErr.constraint).toBe(
        'maintenance_tasks_cancellation_reason_status_check',
      );

      const selfId = randomUUID();
      const selfRefErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_mnt_self_previous',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "maintenance_tasks" ("id", "msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "previous_task_id", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $1, $10)`,
            [
              selfId,
              mspId,
              clientId,
              8,
              'MNT-0008',
              'Auto-referencia',
              MaintenanceStatus.SCHEDULED,
              MaintenancePriority.LOW,
              MaintenanceFrequency.MONTHLY,
              userId,
            ],
          );
        },
      );
      expect(selfRefErr.code).toBe('23514');
      expect(selfRefErr.constraint).toBe(
        'maintenance_tasks_previous_task_distinct_check',
      );
    } finally {
      await queryRunner.rollbackTransaction();
      await queryRunner.release();
    }
  });

  it('valida índices únicos de maintenance_tasks (23505) incluso tras deleted_at y entre MSPs distintas', async () => {
    const queryRunner = ds.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const { mspId, clientId, userId } = await seedOrgAndUserInTx(queryRunner);

      const msp2Id = randomUUID();
      const client2Id = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "organizations" ("id", "name", "slug", "type")
         VALUES ($1, $2, $3, $4)`,
        [
          msp2Id,
          'MSP 2 MNT',
          `msp2-mnt-${msp2Id.slice(0, 8)}`,
          OrganizationType.MSP,
        ],
      );
      await queryRunner.manager.query(
        `INSERT INTO "organizations" ("id", "name", "slug", "type", "msp_id")
         VALUES ($1, $2, $3, $4, $5)`,
        [
          client2Id,
          'Client 2 MNT',
          `client2-mnt-${client2Id.slice(0, 8)}`,
          OrganizationType.CLIENT,
          msp2Id,
        ],
      );

      const firstTaskId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "maintenance_tasks" ("id", "msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "completed_at", "created_by_user_id")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW(), $10)`,
        [
          firstTaskId,
          mspId,
          clientId,
          1,
          'MNT-0001',
          'Preventivo 1',
          MaintenanceStatus.COMPLETED,
          MaintenancePriority.MEDIUM,
          MaintenanceFrequency.MONTHLY,
          userId,
        ],
      );

      // Baja lógica NO libera task_number ni code dentro de la misma MSP
      await queryRunner.manager.query(
        `UPDATE "maintenance_tasks" SET "deleted_at" = NOW() WHERE "id" = $1`,
        [firstTaskId],
      );

      const dupNumErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_dup_mnt_number',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "maintenance_tasks" ("msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9)`,
            [
              mspId,
              clientId,
              1,
              'MNT-9999',
              'Dup task_number',
              MaintenanceStatus.SCHEDULED,
              MaintenancePriority.MEDIUM,
              MaintenanceFrequency.NONE,
              userId,
            ],
          );
        },
      );
      expect(dupNumErr.code).toBe('23505');
      expect(dupNumErr.constraint).toBe(
        'uq_maintenance_tasks_msp_id_task_number',
      );

      const dupCodeErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_dup_mnt_code',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "maintenance_tasks" ("msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9)`,
            [
              mspId,
              clientId,
              2,
              'MNT-0001',
              'Dup code',
              MaintenanceStatus.SCHEDULED,
              MaintenancePriority.MEDIUM,
              MaintenanceFrequency.NONE,
              userId,
            ],
          );
        },
      );
      expect(dupCodeErr.code).toBe('23505');
      expect(dupCodeErr.constraint).toBe('uq_maintenance_tasks_msp_id_code');

      // Múltiples tareas con previous_task_id NULL permitidas, pero no duplicar el mismo previous_task_id
      await queryRunner.manager.query(
        `INSERT INTO "maintenance_tasks" ("msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "previous_task_id", "created_by_user_id")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9, $10)`,
        [
          mspId,
          clientId,
          2,
          'MNT-0002',
          'Sucesora 1',
          MaintenanceStatus.SCHEDULED,
          MaintenancePriority.MEDIUM,
          MaintenanceFrequency.MONTHLY,
          firstTaskId,
          userId,
        ],
      );

      const dupPrevErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_dup_mnt_prev',
        async () => {
          await queryRunner.manager.query(
            `INSERT INTO "maintenance_tasks" ("msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "previous_task_id", "created_by_user_id")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9, $10)`,
            [
              mspId,
              clientId,
              3,
              'MNT-0003',
              'Sucesora duplicada',
              MaintenanceStatus.SCHEDULED,
              MaintenancePriority.MEDIUM,
              MaintenanceFrequency.MONTHLY,
              firstTaskId,
              userId,
            ],
          );
        },
      );
      expect(dupPrevErr.code).toBe('23505');
      expect(dupPrevErr.constraint).toBe(
        'uq_maintenance_tasks_previous_task_id',
      );

      // Otra MSP sí puede usar task_number = 1 y code = 'MNT-0001'
      await queryRunner.manager.query(
        `INSERT INTO "maintenance_tasks" ("msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "created_by_user_id")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9)`,
        [
          msp2Id,
          client2Id,
          1,
          'MNT-0001',
          'Preventivo MSP 2',
          MaintenanceStatus.SCHEDULED,
          MaintenancePriority.MEDIUM,
          MaintenanceFrequency.NONE,
          userId,
        ],
      );
    } finally {
      await queryRunner.rollbackTransaction();
      await queryRunner.release();
    }
  });

  it('valida FKs ON DELETE RESTRICT (23503) en maintenance_tasks', async () => {
    const queryRunner = ds.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const { mspId, clientId, userId } = await seedOrgAndUserInTx(queryRunner);

      const technicianId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "users" ("id", "email", "password_hash", "full_name")
         VALUES ($1, $2, 'hash', 'MNT Tech FK')`,
        [technicianId, `mnt-tech-${technicianId.slice(0, 8)}@example.test`],
      );

      const assetId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "assets" ("id", "organization_id", "name", "category", "status")
         VALUES ($1, $2, $3, $4, $5)`,
        [
          assetId,
          clientId,
          'UPS FK',
          AssetCategory.OTHER,
          AssetStatus.IN_STOCK,
        ],
      );

      const firstTaskId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "maintenance_tasks" ("id", "msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "completed_at", "created_by_user_id")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW(), $10)`,
        [
          firstTaskId,
          mspId,
          clientId,
          1,
          'MNT-0001',
          'Tarea origen FK',
          MaintenanceStatus.COMPLETED,
          MaintenancePriority.MEDIUM,
          MaintenanceFrequency.MONTHLY,
          userId,
        ],
      );

      const secondTaskId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "maintenance_tasks" ("id", "msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "created_by_user_id", "assigned_to_id", "asset_id", "previous_task_id")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10, $11, $12, $13)`,
        [
          secondTaskId,
          mspId,
          clientId,
          2,
          'MNT-0002',
          'Tarea sucesora FK',
          MaintenanceStatus.SCHEDULED,
          MaintenancePriority.HIGH,
          MaintenanceFrequency.MONTHLY,
          userId,
          technicianId,
          assetId,
          firstTaskId,
        ],
      );

      const prevErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_del_mnt_prev',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "maintenance_tasks" WHERE "id" = $1`,
            [firstTaskId],
          );
        },
      );
      expect(prevErr.code).toBe('23503');
      expect(prevErr.constraint).toBe('FK_maintenance_tasks_previous_task_id');

      const assetErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_del_mnt_asset',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "assets" WHERE "id" = $1`,
            [assetId],
          );
        },
      );
      expect(assetErr.code).toBe('23503');
      expect(assetErr.constraint).toBe('FK_maintenance_tasks_asset_id');

      const techErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_del_mnt_tech',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "users" WHERE "id" = $1`,
            [technicianId],
          );
        },
      );
      expect(techErr.code).toBe('23503');
      expect(techErr.constraint).toBe('FK_maintenance_tasks_assigned_to_id');

      const creatorErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_del_mnt_creator',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "users" WHERE "id" = $1`,
            [userId],
          );
        },
      );
      expect(creatorErr.code).toBe('23503');
      expect(creatorErr.constraint).toBe(
        'FK_maintenance_tasks_created_by_user_id',
      );

      // Desvinculamos asset_id y eliminamos el activo para aislar FK_maintenance_tasks_organization_id y FK_maintenance_tasks_msp_id
      await queryRunner.manager.query(
        `UPDATE "maintenance_tasks" SET "asset_id" = NULL WHERE "id" = $1`,
        [secondTaskId],
      );
      await queryRunner.manager.query(`DELETE FROM "assets" WHERE "id" = $1`, [
        assetId,
      ]);

      const clientOrgErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_del_mnt_client',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "organizations" WHERE "id" = $1`,
            [clientId],
          );
        },
      );
      expect(clientOrgErr.code).toBe('23503');
      expect(clientOrgErr.constraint).toBe(
        'FK_maintenance_tasks_organization_id',
      );

      // Aislamos FK_maintenance_tasks_msp_id: eliminamos las tareas y el CLIENT
      // dependiente para que organizations.msp_id no interfiera en el DELETE del MSP.
      await queryRunner.manager.query(
        `DELETE FROM "maintenance_tasks" WHERE "id" = $1`,
        [secondTaskId],
      );
      await queryRunner.manager.query(
        `DELETE FROM "maintenance_tasks" WHERE "id" = $1`,
        [firstTaskId],
      );
      await queryRunner.manager.query(
        `DELETE FROM "organizations" WHERE "id" = $1`,
        [clientId],
      );

      const mspBId = randomUUID();
      const clientBId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "organizations" ("id", "name", "slug", "type")
         VALUES ($1, $2, $3, $4)`,
        [
          mspBId,
          'MSP B MNT FK',
          `mspb-mnt-${mspBId.slice(0, 8)}`,
          OrganizationType.MSP,
        ],
      );
      await queryRunner.manager.query(
        `INSERT INTO "organizations" ("id", "name", "slug", "type", "msp_id")
         VALUES ($1, $2, $3, $4, $5)`,
        [
          clientBId,
          'Client B MNT FK',
          `clientb-mnt-${clientBId.slice(0, 8)}`,
          OrganizationType.CLIENT,
          mspBId,
        ],
      );

      const isolatedTaskId = randomUUID();
      await queryRunner.manager.query(
        `INSERT INTO "maintenance_tasks" ("id", "msp_id", "organization_id", "task_number", "code", "title", "status", "priority", "frequency", "scheduled_at", "created_by_user_id")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10)`,
        [
          isolatedTaskId,
          mspId,
          clientBId,
          1,
          'MNT-0001',
          'Tarea FK MSP aislada',
          MaintenanceStatus.SCHEDULED,
          MaintenancePriority.MEDIUM,
          MaintenanceFrequency.NONE,
          userId,
        ],
      );

      await assertMspRestrictForeignKey(
        queryRunner,
        'maintenance_tasks',
        'FK_maintenance_tasks_msp_id',
      );
      await assertOnlyExpectedIncomingReference(queryRunner, mspId, {
        tabla: 'maintenance_tasks',
        columna: 'msp_id',
      });

      const mspOrgErr = await runSavepointExpectingFailure(
        queryRunner,
        'sp_del_mnt_msp',
        async () => {
          await queryRunner.manager.query(
            `DELETE FROM "organizations" WHERE "id" = $1`,
            [mspId],
          );
        },
      );
      expect(mspOrgErr.code).toBe('23503');
      expect(mspOrgErr.constraint).toBe('FK_maintenance_tasks_msp_id');
    } finally {
      await queryRunner.rollbackTransaction();
      await queryRunner.release();
    }
  });
});
