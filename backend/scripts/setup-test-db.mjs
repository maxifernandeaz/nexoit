import { spawn } from 'node:child_process';
import console from 'node:console';
import path from 'node:path';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, '../.env');
dotenv.config({ path: envPath, override: false });

const testUrl = process.env.TEST_DATABASE_URL;
const devUrl = process.env.DATABASE_URL;

// Validación fail-fast Fase 1
if (!testUrl || typeof testUrl !== 'string' || testUrl.trim() === '') {
  console.error('Error: TEST_DATABASE_URL no está definida.');
  process.exit(1);
}

if (!devUrl || typeof devUrl !== 'string' || devUrl.trim() === '') {
  console.error('Error: DATABASE_URL no está definida.');
  process.exit(1);
}

let parsedTest;
try {
  parsedTest = new URL(testUrl);
} catch {
  console.error('Error: TEST_DATABASE_URL no es una URL válida.');
  process.exit(1);
}

let parsedDev;
try {
  parsedDev = new URL(devUrl);
} catch {
  console.error('Error: DATABASE_URL no es una URL válida.');
  process.exit(1);
}

const VALID_PROTOCOLS = new Set(['postgres:', 'postgresql:']);

if (!VALID_PROTOCOLS.has(parsedTest.protocol)) {
  console.error(
    'Error: TEST_DATABASE_URL debe usar protocolo postgres: o postgresql:.',
  );
  process.exit(1);
}

if (!VALID_PROTOCOLS.has(parsedDev.protocol)) {
  console.error(
    'Error: DATABASE_URL debe usar protocolo postgres: o postgresql:.',
  );
  process.exit(1);
}

const testDbName = parsedTest.pathname.replace(/^\//, '');
const devDbName = parsedDev.pathname.replace(/^\//, '');

if (!testDbName) {
  console.error('Error: TEST_DATABASE_URL no especifica una base de datos.');
  process.exit(1);
}

if (!devDbName) {
  console.error('Error: DATABASE_URL no especifica una base de datos.');
  process.exit(1);
}

if (testDbName !== 'nexoit_test') {
  console.error(
    'Error: TEST_DATABASE_URL debe apuntar estrictamente a la base de datos "nexoit_test".',
  );
  process.exit(1);
}

if (devDbName === 'nexoit_test') {
  console.error(
    'Error: DATABASE_URL original no puede apuntar a "nexoit_test".',
  );
  process.exit(1);
}

if (testUrl === devUrl || testDbName === devDbName) {
  console.error(
    'Error: DATABASE_URL y TEST_DATABASE_URL deben ser diferentes.',
  );
  process.exit(1);
}

async function main() {
  console.log('Validación fail-fast Fase 1 superada con éxito.');

  // Conectar a la base administrativa postgres derivada de TEST_DATABASE_URL
  const adminUrl = new URL(parsedTest.toString());
  adminUrl.pathname = '/postgres';

  const client = new pg.Client({
    connectionString: adminUrl.toString(),
  });

  try {
    await client.connect();
    const result = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      ['nexoit_test'],
    );

    if (result.rowCount === 0) {
      console.log('Base de datos "nexoit_test" no existe. Creándola...');
      await client.query('CREATE DATABASE "nexoit_test";');
      console.log('Base de datos "nexoit_test" creada exitosamente.');
    } else {
      console.log('Base de datos "nexoit_test" ya existe.');
    }
  } catch (err) {
    const errorMsg =
      err instanceof Error && err.message
        ? err.message
        : err && typeof err === 'object' && 'code' in err
          ? String(err.code)
          : String(err);
    console.error(
      `Error al conectar con la base de datos administrativa: ${errorMsg}. Verifique que el servidor PostgreSQL esté en ejecución.`,
    );
    process.exit(1);
  } finally {
    await client.end();
  }

  // Ejecutar migraciones sobre nexoit_test pasando DATABASE_URL: testUrl
  console.log('Ejecutando migraciones sobre "nexoit_test"...');
  const isWin = process.platform === 'win32';
  const npmCmd = isWin ? 'npm.cmd' : 'npm';
  const backendDir = path.resolve(__dirname, '..');

  await new Promise((resolve, reject) => {
    const child = spawn(npmCmd, ['run', 'migration:run'], {
      cwd: backendDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        DATABASE_URL: testUrl,
      },
      shell: isWin,
    });

    child.on('error', (err) => {
      reject(new Error(`Error al iniciar migraciones: ${err.message}`));
    });

    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`El proceso de migración terminó con código ${code}`));
      }
    });
  });

  console.log('Base de datos de prueba "nexoit_test" lista y migrada.');
}

main().catch((err) => {
  console.error(
    'Error en setup-test-db:',
    err instanceof Error ? err.message : String(err),
  );
  process.exit(1);
});
