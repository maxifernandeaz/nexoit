import { DataSource } from 'typeorm';

export interface Phase1ValidationResult {
  testDbName: string;
  devDbName: string;
}

export interface Phase2Env {
  NODE_ENV?: string;
  TEST_DATABASE_URL?: string;
  DATABASE_URL?: string;
}

const VALID_PROTOCOLS = new Set(['postgres:', 'postgresql:']);

/**
 * Validador de seguridad fail-fast Fase 1.
 * Se ejecuta antes de cualquier conexión o sobreescritura de entorno.
 * Verifica que TEST_DATABASE_URL apunte a "nexoit_test" y que DATABASE_URL
 * original sea distinta de "nexoit_test" y de TEST_DATABASE_URL.
 */
export function validateFailFastPhase1(
  testUrl?: string,
  devUrl?: string,
): Phase1ValidationResult {
  if (!testUrl || typeof testUrl !== 'string' || testUrl.trim() === '') {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 1): TEST_DATABASE_URL no está definida.',
    );
  }

  if (!devUrl || typeof devUrl !== 'string' || devUrl.trim() === '') {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 1): DATABASE_URL no está definida.',
    );
  }

  let parsedTest: URL;
  try {
    parsedTest = new URL(testUrl);
  } catch {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 1): TEST_DATABASE_URL no es una URL válida.',
    );
  }

  let parsedDev: URL;
  try {
    parsedDev = new URL(devUrl);
  } catch {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 1): DATABASE_URL no es una URL válida.',
    );
  }

  if (!VALID_PROTOCOLS.has(parsedTest.protocol)) {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 1): TEST_DATABASE_URL debe usar protocolo postgres: o postgresql:.',
    );
  }

  if (!VALID_PROTOCOLS.has(parsedDev.protocol)) {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 1): DATABASE_URL debe usar protocolo postgres: o postgresql:.',
    );
  }

  const testDbName = parsedTest.pathname.replace(/^\//, '');
  const devDbName = parsedDev.pathname.replace(/^\//, '');

  if (!testDbName) {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 1): TEST_DATABASE_URL no especifica una base de datos.',
    );
  }

  if (!devDbName) {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 1): DATABASE_URL no especifica una base de datos.',
    );
  }

  if (testDbName !== 'nexoit_test') {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 1): TEST_DATABASE_URL debe apuntar estrictamente a la base de datos "nexoit_test".',
    );
  }

  if (devDbName === 'nexoit_test') {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 1): DATABASE_URL original no puede apuntar a "nexoit_test".',
    );
  }

  if (testUrl === devUrl || testDbName === devDbName) {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 1): DATABASE_URL y TEST_DATABASE_URL deben ser diferentes.',
    );
  }

  return { testDbName, devDbName };
}

/**
 * Validador de seguridad fail-fast Fase 2.
 * Se ejecuta justo antes del TRUNCATE en tests E2E.
 * Valida NODE_ENV === 'test', que ambas URLs apunten a "nexoit_test"
 * y que la conexión activa esté conectada estrictamente a "nexoit_test".
 */
export async function validateFailFastPhase2(
  dataSource: Pick<DataSource, 'query'>,
  env: Phase2Env = process.env,
): Promise<void> {
  if (env.NODE_ENV !== 'test') {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 2): NODE_ENV debe ser estrictamente "test".',
    );
  }

  const testUrl = env.TEST_DATABASE_URL;
  const devUrl = env.DATABASE_URL;

  if (!testUrl || typeof testUrl !== 'string' || testUrl.trim() === '') {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 2): TEST_DATABASE_URL no está definida.',
    );
  }

  if (!devUrl || typeof devUrl !== 'string' || devUrl.trim() === '') {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 2): DATABASE_URL no está definida.',
    );
  }

  let parsedTest: URL;
  try {
    parsedTest = new URL(testUrl);
  } catch {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 2): TEST_DATABASE_URL no es una URL válida.',
    );
  }

  let parsedDev: URL;
  try {
    parsedDev = new URL(devUrl);
  } catch {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 2): DATABASE_URL no es una URL válida.',
    );
  }

  if (!VALID_PROTOCOLS.has(parsedTest.protocol)) {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 2): TEST_DATABASE_URL debe usar protocolo postgres: o postgresql:.',
    );
  }

  if (!VALID_PROTOCOLS.has(parsedDev.protocol)) {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 2): DATABASE_URL debe usar protocolo postgres: o postgresql:.',
    );
  }

  const testDbName = parsedTest.pathname.replace(/^\//, '');
  const devDbName = parsedDev.pathname.replace(/^\//, '');

  if (testDbName !== 'nexoit_test' || devDbName !== 'nexoit_test') {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 2): Tanto TEST_DATABASE_URL como DATABASE_URL deben apuntar estrictamente a "nexoit_test".',
    );
  }

  const rows = (await dataSource.query(
    'SELECT current_database() AS db',
  )) as Array<{ db?: string }>;

  const currentDb =
    Array.isArray(rows) && rows[0]?.db ? String(rows[0].db) : null;

  if (currentDb !== 'nexoit_test') {
    throw new Error(
      'Fallo de seguridad fail-fast (Fase 2): La conexión activa no está conectada a "nexoit_test". Operación abortada.',
    );
  }
}

/**
 * Trunca todas las tablas de negocio en la base de datos de test reseteando IDs.
 * Ejecuta previamente la validación fail-fast Fase 2.
 */
export async function truncateAll(
  dataSource: DataSource | Pick<DataSource, 'query'>,
): Promise<void> {
  await validateFailFastPhase2(dataSource);
  await dataSource.query(
    'TRUNCATE TABLE ticket_comments, tickets, maintenance_tasks, assets, audit_logs, refresh_tokens, invitations, memberships, organizations, users RESTART IDENTITY CASCADE;',
  );
}
