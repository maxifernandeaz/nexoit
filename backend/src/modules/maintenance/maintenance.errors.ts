import {
  BadRequestException,
  ConflictException,
  HttpException,
} from '@nestjs/common';
import { isRetryablePostgresError } from '../../common/utils/transaction-retry.util.js';
import {
  MAINTENANCE_CANCELLATION_REASON_STATUS_CHECK_NAME,
  MAINTENANCE_CANCELLED_AT_STATUS_CHECK_NAME,
  MAINTENANCE_CODE_CONFLICT_MESSAGE,
  MAINTENANCE_CODE_UNIQUE_INDEX_NAME,
  MAINTENANCE_COMPLETED_AT_STATUS_CHECK_NAME,
  MAINTENANCE_COMPLETION_NOTES_STATUS_CHECK_NAME,
  MAINTENANCE_INVALID_STATE_CONSTRAINT_MESSAGE,
  MAINTENANCE_MSP_ORG_DISTINCT_CHECK_NAME,
  MAINTENANCE_NUMBER_UNIQUE_INDEX_NAME,
  MAINTENANCE_PREVIOUS_TASK_DISTINCT_CHECK_NAME,
  MAINTENANCE_PREVIOUS_TASK_UNIQUE_INDEX_NAME,
  MAINTENANCE_RECURRENCE_CONFLICT_MESSAGE,
  MAINTENANCE_TASK_NUMBER_CHECK_NAME,
} from './maintenance.constants.js';

export class LockSetChangedError extends Error {
  constructor(
    message = 'El conjunto de locks cambió durante la ejecución transaccional',
  ) {
    super(message);
    this.name = 'LockSetChangedError';
  }
}

export function isRetryableMaintenanceError(error: unknown): boolean {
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

const MAINTENANCE_CHECK_CONSTRAINTS = new Set<string>([
  MAINTENANCE_TASK_NUMBER_CHECK_NAME,
  MAINTENANCE_MSP_ORG_DISTINCT_CHECK_NAME,
  MAINTENANCE_COMPLETED_AT_STATUS_CHECK_NAME,
  MAINTENANCE_CANCELLED_AT_STATUS_CHECK_NAME,
  MAINTENANCE_COMPLETION_NOTES_STATUS_CHECK_NAME,
  MAINTENANCE_CANCELLATION_REASON_STATUS_CHECK_NAME,
  MAINTENANCE_PREVIOUS_TASK_DISTINCT_CHECK_NAME,
]);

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

export function isMaintenancePreviousTaskUniqueViolation(
  error: unknown,
): boolean {
  const { code, constraint, detail } = extractPostgresErrorMetadata(error);
  if (code !== '23505') {
    return false;
  }

  if (constraint) {
    return constraint === MAINTENANCE_PREVIOUS_TASK_UNIQUE_INDEX_NAME;
  }

  if (detail) {
    return detail.includes('(previous_task_id)');
  }

  return false;
}

export function isMaintenanceNumberOrCodeUniqueViolation(
  error: unknown,
): boolean {
  const { code, constraint, detail } = extractPostgresErrorMetadata(error);
  if (code !== '23505') {
    return false;
  }

  if (constraint) {
    return (
      constraint === MAINTENANCE_NUMBER_UNIQUE_INDEX_NAME ||
      constraint === MAINTENANCE_CODE_UNIQUE_INDEX_NAME
    );
  }

  if (detail) {
    return (
      detail.includes('(msp_id, task_number)') ||
      detail.includes('(msp_id, code)')
    );
  }

  return true;
}

export function isMaintenanceCheckConstraintViolation(error: unknown): boolean {
  const { code, constraint } = extractPostgresErrorMetadata(error);
  if (code !== '23514') {
    return false;
  }

  if (constraint) {
    return MAINTENANCE_CHECK_CONSTRAINTS.has(constraint);
  }

  return true;
}

export function mapMaintenancePersistenceError(
  error: unknown,
): HttpException | null {
  if (isMaintenancePreviousTaskUniqueViolation(error)) {
    return new ConflictException(MAINTENANCE_RECURRENCE_CONFLICT_MESSAGE);
  }

  if (isMaintenanceNumberOrCodeUniqueViolation(error)) {
    return new ConflictException(MAINTENANCE_CODE_CONFLICT_MESSAGE);
  }

  if (isMaintenanceCheckConstraintViolation(error)) {
    return new BadRequestException(
      MAINTENANCE_INVALID_STATE_CONSTRAINT_MESSAGE,
    );
  }

  return null;
}
