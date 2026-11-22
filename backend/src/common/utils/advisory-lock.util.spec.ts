import { createHash } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import {
  acquireAdvisoryLocks,
  acquireFamilyAdvisoryLock,
  deriveAdvisoryLockKey,
  deriveFamilyLockKey,
  deriveOrgLockKey,
  deriveUserLockKey,
} from './advisory-lock.util.js';

describe('advisory-lock.util', () => {
  describe('deriveAdvisoryLockKey', () => {
    it('debe calcular de forma determinística la clave bigint con signo usando los primeros 64 bits de sha256', () => {
      const resource = 'family:550e8400-e29b-41d4-a716-446655440000';
      const key1 = deriveAdvisoryLockKey(resource);
      const key2 = deriveAdvisoryLockKey(resource);

      expect(key1).toBe(key2);
      expect(typeof key1).toBe('bigint');

      // Comprobar manualmente con sha256 y readBigInt64BE(0)
      const expected = createHash('sha256')
        .update(resource, 'utf8')
        .digest()
        .readBigInt64BE(0);
      expect(key1).toBe(expected);
    });

    it('debe generar prefijos correctos para family, user y org', () => {
      const id = '550e8400-e29b-41d4-a716-446655440000';
      expect(deriveFamilyLockKey(id)).toBe(
        deriveAdvisoryLockKey(`family:${id}`),
      );
      expect(deriveUserLockKey(id)).toBe(deriveAdvisoryLockKey(`user:${id}`));
      expect(deriveOrgLockKey(id)).toBe(deriveAdvisoryLockKey(`org:${id}`));
    });
  });

  describe('acquireAdvisoryLocks', () => {
    it('debe ordenar las claves numéricamente en orden ascendente y llamar a pg_advisory_xact_lock', async () => {
      const queryMock = vi.fn().mockResolvedValue(undefined);
      const mockManager = {
        query: queryMock,
      } as unknown as EntityManager;

      const r1 = 'resource-a';
      const r2 = 'resource-b';
      const r3 = 'resource-c';

      const k1 = deriveAdvisoryLockKey(r1);
      const k2 = deriveAdvisoryLockKey(r2);
      const k3 = deriveAdvisoryLockKey(r3);

      const expectedSorted = [k1, k2, k3].sort((a, b) =>
        a < b ? -1 : a > b ? 1 : 0,
      );

      const result = await acquireAdvisoryLocks(mockManager, [r1, r2, r3]);

      expect(result).toEqual(expectedSorted);
      expect(queryMock).toHaveBeenCalledTimes(3);

      for (let i = 0; i < expectedSorted.length; i++) {
        expect(queryMock).toHaveBeenNthCalledWith(
          i + 1,
          'SELECT pg_advisory_xact_lock($1::bigint)',
          [expectedSorted[i].toString()],
        );
      }
    });

    it('debe deduplicar recursos que produzcan la misma clave', async () => {
      const queryMock = vi.fn().mockResolvedValue(undefined);
      const mockManager = {
        query: queryMock,
      } as unknown as EntityManager;

      const resource = 'family:same-id';
      const result = await acquireAdvisoryLocks(mockManager, [
        resource,
        resource,
      ]);

      expect(result).toHaveLength(1);
      expect(queryMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('acquireFamilyAdvisoryLock', () => {
    it('debe invocar acquireAdvisoryLocks con el recurso family:<familyId>', async () => {
      const queryMock = vi.fn().mockResolvedValue(undefined);
      const mockManager = {
        query: queryMock,
      } as unknown as EntityManager;

      const familyId = '123-abc';
      const key = await acquireFamilyAdvisoryLock(mockManager, familyId);

      expect(key).toBe(deriveFamilyLockKey(familyId));
      expect(queryMock).toHaveBeenCalledWith(
        'SELECT pg_advisory_xact_lock($1::bigint)',
        [key.toString()],
      );
    });
  });
});
