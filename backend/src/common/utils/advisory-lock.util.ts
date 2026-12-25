import { createHash } from 'node:crypto';
import type { EntityManager } from 'typeorm';

/**
 * Deriva una clave determinística de 64 bits con signo para PostgreSQL advisory locks.
 * Utiliza los primeros 64 bits (8 bytes) de sha256 interpretados como Big-Endian signed int64.
 */
export function deriveAdvisoryLockKey(resource: string): bigint {
  const hash = createHash('sha256').update(resource, 'utf8').digest();
  return hash.readBigInt64BE(0);
}

export function deriveFamilyLockKey(familyId: string): bigint {
  return deriveAdvisoryLockKey(`family:${familyId}`);
}

export function deriveUserLockKey(userId: string): bigint {
  return deriveAdvisoryLockKey(`user:${userId}`);
}

export function deriveOrgLockKey(orgId: string): bigint {
  return deriveAdvisoryLockKey(`org:${orgId}`);
}

/**
 * Adquiere pg_advisory_xact_lock para un conjunto de recursos.
 * Ordena las claves numéricamente en orden ascendente y elimina duplicados
 * para garantizar la prevención de deadlocks entre transacciones concurrentes.
 */
export async function acquireAdvisoryLocks(
  manager: EntityManager,
  resources: string[],
): Promise<bigint[]> {
  const uniqueKeysMap = new Map<bigint, string>();
  for (const resource of resources) {
    const key = deriveAdvisoryLockKey(resource);
    uniqueKeysMap.set(key, resource);
  }

  const sortedKeys = Array.from(uniqueKeysMap.keys()).sort((a, b) => {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  });

  for (const key of sortedKeys) {
    await manager.query('SELECT pg_advisory_xact_lock($1::bigint)', [
      key.toString(),
    ]);
  }

  return sortedKeys;
}

/**
 * Helper específico para adquirir el advisory lock transaccional de una familia de refresh tokens.
 */
export async function acquireFamilyAdvisoryLock(
  manager: EntityManager,
  familyId: string,
): Promise<bigint> {
  const [lockedKey] = await acquireAdvisoryLocks(manager, [
    `family:${familyId}`,
  ]);
  return lockedKey;
}
