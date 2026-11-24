import { Logger, ServiceUnavailableException } from '@nestjs/common';

export type TransactionRetryOptions = {
  maxAttempts?: number;
  minBackoffMs?: number;
  maxBackoffMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  isRetryable?: (error: unknown) => boolean;
};

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_MIN_BACKOFF_MS = 50;
const DEFAULT_MAX_BACKOFF_MS = 200;

const logger = new Logger('TransactionRetry');

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Detecta si un error proviene de PostgreSQL y corresponde a fallos transitorios de concurrencia:
 * - 40001: serialization_failure
 * - 40P01: deadlock_detected
 */
export function isRetryablePostgresError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const record = error as Record<string, unknown>;
  const directCode = typeof record.code === 'string' ? record.code : undefined;

  let driverCode: string | undefined;
  if (record.driverError && typeof record.driverError === 'object') {
    const driverRecord = record.driverError as Record<string, unknown>;
    if (typeof driverRecord.code === 'string') {
      driverCode = driverRecord.code;
    }
  }

  const code = directCode ?? driverCode;
  return code === '40001' || code === '40P01';
}

/**
 * Ejecuta una operación transaccional reintentando únicamente ante deadlocks (40P01)
 * o fallos de serialización (40001). Cualquier otro error se propaga de inmediato.
 */
export async function runWithTransactionRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: TransactionRetryOptions = {},
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const minBackoff = options.minBackoffMs ?? DEFAULT_MIN_BACKOFF_MS;
  const maxBackoff = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
  const sleep = options.sleepFn ?? defaultSleep;
  const isRetryable = options.isRetryable ?? isRetryablePostgresError;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation(attempt);
    } catch (err: unknown) {
      if (!isRetryable(err)) {
        throw err;
      }

      if (attempt >= maxAttempts) {
        break;
      }

      // Backoff con jitter entre minBackoff y maxBackoff
      const jitterMs =
        Math.floor(Math.random() * (maxBackoff - minBackoff + 1)) + minBackoff;
      await sleep(jitterMs);
    }
  }

  logger.error(
    `Transacción falló tras ${maxAttempts} intentos por contención concurrente o deadlock.`,
  );

  throw new ServiceUnavailableException({
    statusCode: 503,
    message: 'Servicio no disponible',
  });
}
