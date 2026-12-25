import { describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import {
  truncateAll,
  validateFailFastPhase1,
  validateFailFastPhase2,
} from './test-db.js';

describe('Seguridad fail-fast de base de datos de pruebas', () => {
  const validTestUrl =
    'postgresql://nexoit:secret_test_password@localhost:5432/nexoit_test';
  const validDevUrl =
    'postgresql://nexoit:secret_dev_password@localhost:5432/nexoit';

  describe('Fase 1: Validación previa a conexiones y sobreescrituras', () => {
    it('rechaza si falta TEST_DATABASE_URL', () => {
      expect(() => validateFailFastPhase1(undefined, validDevUrl)).toThrow(
        /TEST_DATABASE_URL no está definida/,
      );
      expect(() => validateFailFastPhase1('', validDevUrl)).toThrow(
        /TEST_DATABASE_URL no está definida/,
      );
    });

    it('rechaza si falta DATABASE_URL', () => {
      expect(() => validateFailFastPhase1(validTestUrl, undefined)).toThrow(
        /DATABASE_URL no está definida/,
      );
      expect(() => validateFailFastPhase1(validTestUrl, '')).toThrow(
        /DATABASE_URL no está definida/,
      );
    });

    it('rechaza si TEST_DATABASE_URL o DATABASE_URL no son URLs válidas', () => {
      expect(() =>
        validateFailFastPhase1('not-a-valid-url', validDevUrl),
      ).toThrow(/TEST_DATABASE_URL no es una URL válida/);
      expect(() =>
        validateFailFastPhase1(validTestUrl, 'not-a-valid-url'),
      ).toThrow(/DATABASE_URL no es una URL válida/);
    });

    it('rechaza si alguna URL no usa protocolo postgres: o postgresql:', () => {
      const mysqlTestUrl = 'mysql://nexoit:secret@localhost:3306/nexoit_test';
      const httpDevUrl = 'http://localhost:5432/nexoit';

      expect(() => validateFailFastPhase1(mysqlTestUrl, validDevUrl)).toThrow(
        /protocolo postgres: o postgresql:/,
      );
      expect(() => validateFailFastPhase1(validTestUrl, httpDevUrl)).toThrow(
        /protocolo postgres: o postgresql:/,
      );
    });

    it('rechaza si TEST_DATABASE_URL no especifica una base de datos', () => {
      const noDbUrl = 'postgresql://localhost:5432/';
      expect(() => validateFailFastPhase1(noDbUrl, validDevUrl)).toThrow(
        /TEST_DATABASE_URL no especifica una base de datos/,
      );
    });

    it('rechaza si DATABASE_URL no especifica una base de datos', () => {
      const noDbUrl = 'postgresql://localhost:5432/';
      expect(() => validateFailFastPhase1(validTestUrl, noDbUrl)).toThrow(
        /DATABASE_URL no especifica una base de datos/,
      );
    });

    it('rechaza si TEST_DATABASE_URL apunta a una base distinta de "nexoit_test"', () => {
      const wrongTestUrl =
        'postgresql://nexoit:secret@localhost:5432/nexoit_dev';
      expect(() => validateFailFastPhase1(wrongTestUrl, validDevUrl)).toThrow(
        /TEST_DATABASE_URL debe apuntar estrictamente a la base de datos "nexoit_test"/,
      );
    });

    it('rechaza si DATABASE_URL original apunta a "nexoit_test"', () => {
      const devPointsToTest =
        'postgresql://nexoit:secret@localhost:5432/nexoit_test';
      expect(() =>
        validateFailFastPhase1(validTestUrl, devPointsToTest),
      ).toThrow(/DATABASE_URL original no puede apuntar a "nexoit_test"/);
    });

    it('rechaza si DATABASE_URL y TEST_DATABASE_URL son idénticas', () => {
      const sameUrl = 'postgresql://nexoit:secret@localhost:5432/nexoit_test';
      // Aunque devDb apuntara a otra cosa o si ambas fueran la misma
      expect(() => validateFailFastPhase1(sameUrl, sameUrl)).toThrow();
    });

    it('acepta configuración válida con postgres: o postgresql:', () => {
      const res = validateFailFastPhase1(validTestUrl, validDevUrl);
      expect(res).toEqual({
        testDbName: 'nexoit_test',
        devDbName: 'nexoit',
      });

      const altTestUrl =
        'postgres://nexoit:secret_test_password@localhost:5432/nexoit_test';
      const altDevUrl =
        'postgres://nexoit:secret_dev_password@localhost:5432/nexoit_development';
      const altRes = validateFailFastPhase1(altTestUrl, altDevUrl);
      expect(altRes).toEqual({
        testDbName: 'nexoit_test',
        devDbName: 'nexoit_development',
      });
    });

    it('garantiza que los errores emitidos NUNCA contengan credenciales ni la URL completa', () => {
      const sensitivePassword = 'super_secret_sensitive_password_12345';
      const sensitiveUser = 'super_secret_user';
      const sensitiveUrl = `postgresql://${sensitiveUser}:${sensitivePassword}@localhost:5432/wrong_db`;

      try {
        validateFailFastPhase1(sensitiveUrl, validDevUrl);
        expect.unreachable('Debería haber lanzado error');
      } catch (error) {
        const message = (error as Error).message;
        expect(message).not.toContain(sensitivePassword);
        expect(message).not.toContain(sensitiveUser);
        expect(message).not.toContain(sensitiveUrl);
      }

      try {
        validateFailFastPhase1(
          'mysql://user:super_secret_pass@localhost/nexoit_test',
          validDevUrl,
        );
        expect.unreachable('Debería haber lanzado error');
      } catch (error) {
        const message = (error as Error).message;
        expect(message).not.toContain('super_secret_pass');
      }
    });
  });

  describe('Fase 2: Validación previa a TRUNCATE', () => {
    const postSetupEnv = {
      NODE_ENV: 'test',
      TEST_DATABASE_URL: validTestUrl,
      DATABASE_URL: validTestUrl, // En Fase 2, setup-env.ts ya sobrescribió DATABASE_URL con TEST_DATABASE_URL
    };

    it('rechaza si NODE_ENV !== "test"', async () => {
      const mockDataSource = {
        query: vi.fn().mockResolvedValue([{ db: 'nexoit_test' }]),
      };

      await expect(
        validateFailFastPhase2(mockDataSource, {
          ...postSetupEnv,
          NODE_ENV: 'development',
        }),
      ).rejects.toThrow(/NODE_ENV debe ser estrictamente "test"/);

      await expect(
        validateFailFastPhase2(mockDataSource, {
          ...postSetupEnv,
          NODE_ENV: 'production',
        }),
      ).rejects.toThrow(/NODE_ENV debe ser estrictamente "test"/);
    });

    it('rechaza si TEST_DATABASE_URL o DATABASE_URL faltan o son inválidas', async () => {
      const mockDataSource = {
        query: vi.fn().mockResolvedValue([{ db: 'nexoit_test' }]),
      };

      await expect(
        validateFailFastPhase2(mockDataSource, {
          ...postSetupEnv,
          TEST_DATABASE_URL: undefined,
        }),
      ).rejects.toThrow(/TEST_DATABASE_URL no está definida/);

      await expect(
        validateFailFastPhase2(mockDataSource, {
          ...postSetupEnv,
          DATABASE_URL: undefined,
        }),
      ).rejects.toThrow(/DATABASE_URL no está definida/);

      await expect(
        validateFailFastPhase2(mockDataSource, {
          ...postSetupEnv,
          TEST_DATABASE_URL: 'invalid-url',
        }),
      ).rejects.toThrow(/TEST_DATABASE_URL no es una URL válida/);
    });

    it('rechaza si TEST_DATABASE_URL o DATABASE_URL no apuntan a "nexoit_test"', async () => {
      const mockDataSource = {
        query: vi.fn().mockResolvedValue([{ db: 'nexoit_test' }]),
      };

      await expect(
        validateFailFastPhase2(mockDataSource, {
          ...postSetupEnv,
          DATABASE_URL: validDevUrl,
        }),
      ).rejects.toThrow(
        /Tanto TEST_DATABASE_URL como DATABASE_URL deben apuntar estrictamente a "nexoit_test"/,
      );

      await expect(
        validateFailFastPhase2(mockDataSource, {
          ...postSetupEnv,
          TEST_DATABASE_URL: 'postgresql://localhost:5432/other_db',
        }),
      ).rejects.toThrow(
        /Tanto TEST_DATABASE_URL como DATABASE_URL deben apuntar estrictamente a "nexoit_test"/,
      );
    });

    it('rechaza si la conexión activa devuelve una base de datos distinta de "nexoit_test"', async () => {
      const mockDataSource = {
        query: vi.fn().mockResolvedValue([{ db: 'nexoit_dev' }]),
      };

      await expect(
        validateFailFastPhase2(mockDataSource, postSetupEnv),
      ).rejects.toThrow(
        /La conexión activa no está conectada a "nexoit_test"\. Operación abortada\./,
      );
      expect(mockDataSource.query).toHaveBeenCalledWith(
        'SELECT current_database() AS db',
      );
    });

    it('truncateAll ejecuta TRUNCATE únicamente tras pasar todas las validaciones', async () => {
      const mockDataSource = {
        query: vi.fn().mockImplementation(async (sql: string) => {
          if (sql === 'SELECT current_database() AS db') {
            return [{ db: 'nexoit_test' }];
          }
          if (sql.startsWith('TRUNCATE TABLE')) {
            return [];
          }
          throw new Error(`Unexpected SQL: ${sql}`);
        }),
      } as unknown as DataSource;

      // Usar process.env configurado para Fase 2
      const origNodeEnv = process.env.NODE_ENV;
      const origTestDb = process.env.TEST_DATABASE_URL;
      const origDb = process.env.DATABASE_URL;

      try {
        process.env.NODE_ENV = 'test';
        process.env.TEST_DATABASE_URL = validTestUrl;
        process.env.DATABASE_URL = validTestUrl;

        await truncateAll(mockDataSource);

        expect(mockDataSource.query).toHaveBeenCalledWith(
          'SELECT current_database() AS db',
        );
        expect(mockDataSource.query).toHaveBeenCalledWith(
          'TRUNCATE TABLE ticket_comments, tickets, maintenance_tasks, assets, audit_logs, refresh_tokens, invitations, memberships, organizations, users RESTART IDENTITY CASCADE;',
        );
      } finally {
        process.env.NODE_ENV = origNodeEnv;
        process.env.TEST_DATABASE_URL = origTestDb;
        process.env.DATABASE_URL = origDb;
      }
    });

    it('garantiza que los errores de Fase 2 NUNCA expongan credenciales ni URLs completas', async () => {
      const sensitivePassword = 'phase2_super_secret_password';
      const sensitiveUrl = `postgresql://nexoit:${sensitivePassword}@localhost:5432/wrong_name`;
      const mockDataSource = {
        query: vi.fn().mockResolvedValue([{ db: 'nexoit_test' }]),
      };

      try {
        await validateFailFastPhase2(mockDataSource, {
          NODE_ENV: 'test',
          TEST_DATABASE_URL: sensitiveUrl,
          DATABASE_URL: sensitiveUrl,
        });
        expect.unreachable('Debería haber fallado');
      } catch (error) {
        const message = (error as Error).message;
        expect(message).not.toContain(sensitivePassword);
        expect(message).not.toContain(sensitiveUrl);
      }
    });
  });
});
