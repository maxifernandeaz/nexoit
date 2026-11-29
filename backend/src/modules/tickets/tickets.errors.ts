import {
  BadRequestException,
  ConflictException,
  HttpException,
} from '@nestjs/common';
import { isRetryablePostgresError } from '../../common/utils/transaction-retry.util.js';
import {
  TICKET_CLOSED_AT_STATUS_CHECK_NAME,
  TICKET_CODE_CONFLICT_MESSAGE,
  TICKET_CODE_UNIQUE_INDEX_NAME,
  TICKET_INVALID_STATE_CONSTRAINT_MESSAGE,
  TICKET_MSP_ORG_DISTINCT_CHECK_NAME,
  TICKET_NUMBER_CHECK_NAME,
  TICKET_NUMBER_UNIQUE_INDEX_NAME,
} from './tickets.constants.js';

export class LockSetChangedError extends Error {
  constructor(
    message = 'El conjunto de locks cambió durante la ejecución transaccional',
  ) {
    super(message);
    this.name = 'LockSetChangedError';
  }
}

export function isRetryableTicketError(error: unknown): boolean {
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

export function isTicketNumberOrCodeUniqueViolation(error: unknown): boolean {
  const { code, constraint, detail } = extractPostgresErrorMetadata(error);
  if (code !== '23505') {
    return false;
  }

  if (constraint) {
    return (
      constraint === TICKET_NUMBER_UNIQUE_INDEX_NAME ||
      constraint === TICKET_CODE_UNIQUE_INDEX_NAME
    );
  }

  if (detail) {
    return (
      detail.includes('(msp_id, ticket_number)') ||
      detail.includes('(msp_id, code)')
    );
  }

  return true;
}

export function isTicketCheckConstraintViolation(error: unknown): boolean {
  const { code, constraint } = extractPostgresErrorMetadata(error);
  if (code !== '23514') {
    return false;
  }

  if (constraint) {
    return (
      constraint === TICKET_NUMBER_CHECK_NAME ||
      constraint === TICKET_CLOSED_AT_STATUS_CHECK_NAME ||
      constraint === TICKET_MSP_ORG_DISTINCT_CHECK_NAME
    );
  }

  return true;
}

export function mapTicketPersistenceError(
  error: unknown,
): HttpException | null {
  if (isTicketNumberOrCodeUniqueViolation(error)) {
    return new ConflictException(TICKET_CODE_CONFLICT_MESSAGE);
  }

  if (isTicketCheckConstraintViolation(error)) {
    return new BadRequestException(TICKET_INVALID_STATE_CONSTRAINT_MESSAGE);
  }

  return null;
}
