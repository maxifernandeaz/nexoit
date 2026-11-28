import {
  BadRequestException,
  ConflictException,
  HttpException,
} from '@nestjs/common';
import { isRetryablePostgresError } from '../../common/utils/transaction-retry.util.js';
import {
  ASSET_STATUS_ASSIGNED_USER_CHECK_NAME,
  ASSET_TAG_ALREADY_IN_USE_MESSAGE,
  ASSET_TAG_UNIQUE_INDEX_NAME,
  INACTIVE_STATUS_CANNOT_HAVE_ASSIGNED_USER_MESSAGE,
} from './inventory.constants.js';

export class LockSetChangedError extends Error {
  constructor(
    message = 'El conjunto de locks cambió durante la ejecución transaccional',
  ) {
    super(message);
    this.name = 'LockSetChangedError';
  }
}

export function isRetryableInventoryError(error: unknown): boolean {
  if (error instanceof LockSetChangedError) {
    return true;
  }
  return isRetryablePostgresError(error);
}

type PostgresErrorMetadata = {
  code?: string;
  constraint?: string;
  detail?: string;
};

function extractPostgresErrorMetadata(error: unknown): PostgresErrorMetadata {
  if (!error || typeof error !== 'object') {
    return {};
  }

  const record = error as Record<string, unknown>;
  const driverError =
    record.driverError && typeof record.driverError === 'object'
      ? (record.driverError as Record<string, unknown>)
      : undefined;

  const code =
    typeof record.code === 'string'
      ? record.code
      : typeof driverError?.code === 'string'
        ? driverError.code
        : undefined;

  const constraint =
    typeof driverError?.constraint === 'string'
      ? driverError.constraint
      : typeof record.constraint === 'string'
        ? record.constraint
        : undefined;

  const detail =
    typeof driverError?.detail === 'string'
      ? driverError.detail
      : typeof record.detail === 'string'
        ? record.detail
        : undefined;

  return { code, constraint, detail };
}

export function isAssetTagUniqueViolation(error: unknown): boolean {
  const { code, constraint, detail } = extractPostgresErrorMetadata(error);
  if (code !== '23505') {
    return false;
  }

  if (constraint) {
    return constraint === ASSET_TAG_UNIQUE_INDEX_NAME;
  }

  if (detail) {
    return detail.includes('(organization_id, asset_tag)');
  }

  return true;
}

export function isAssetStatusAssignedUserCheckViolation(
  error: unknown,
): boolean {
  const { code, constraint } = extractPostgresErrorMetadata(error);
  if (code !== '23514') {
    return false;
  }

  if (constraint) {
    return constraint === ASSET_STATUS_ASSIGNED_USER_CHECK_NAME;
  }

  return true;
}

export function mapInventoryPersistenceError(
  error: unknown,
): HttpException | null {
  if (isAssetTagUniqueViolation(error)) {
    return new ConflictException(ASSET_TAG_ALREADY_IN_USE_MESSAGE);
  }

  if (isAssetStatusAssignedUserCheckViolation(error)) {
    return new BadRequestException(
      INACTIVE_STATUS_CANNOT_HAVE_ASSIGNED_USER_MESSAGE,
    );
  }

  return null;
}
