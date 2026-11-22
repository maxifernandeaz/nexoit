import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { validateFailFastPhase1 } from './test-db.js';

declare global {
  var __NEXOIT_ENV_SETUP_DONE__: boolean | undefined;
}

export function setupTestEnvironment(): void {
  if (globalThis.__NEXOIT_ENV_SETUP_DONE__) {
    return;
  }

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const envPath = path.resolve(__dirname, '../../.env');
  dotenv.config({ path: envPath, override: false });

  validateFailFastPhase1(
    process.env.TEST_DATABASE_URL,
    process.env.DATABASE_URL,
  );

  process.env.NODE_ENV = 'test';
  if (process.env.THROTTLING_ENABLED === undefined) {
    process.env.THROTTLING_ENABLED = 'false';
  }

  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

  globalThis.__NEXOIT_ENV_SETUP_DONE__ = true;
}

setupTestEnvironment();
