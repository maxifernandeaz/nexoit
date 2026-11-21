import 'reflect-metadata';
import { DataSource, QueryFailedError } from 'typeorm';
import dataSource from '../src/database/data-source.js';
import { Role } from '../src/database/entities/enums.js';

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
});
