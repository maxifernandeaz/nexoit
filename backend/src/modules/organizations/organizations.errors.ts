import { isRetryablePostgresError } from '../../common/utils/transaction-retry.util.js';

export class LockSetChangedError extends Error {
  constructor(
    message = 'El conjunto de locks cambió durante la ejecución transaccional',
  ) {
    super(message);
    this.name = 'LockSetChangedError';
  }
}

export function isRetryableOrganizationError(error: unknown): boolean {
  if (error instanceof LockSetChangedError) {
    return true;
  }
  return isRetryablePostgresError(error);
}
