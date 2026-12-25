export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MIN_LIMIT = 1;
export const MAX_LIMIT = 100;

export const MAX_DATE_RANGE_DAYS = 90;
export const MAX_DATE_RANGE_MS = MAX_DATE_RANGE_DAYS * 24 * 60 * 60 * 1000;

/**
 * Política de retención de `AuditLog` en el MVP:
 * - Conservación indefinida durante el MVP sin purga automática.
 * - Retención operativa mínima garantizada de 365 días (`AUDIT_RETENTION_DAYS`).
 * - La tabla `audit_logs` permanece estrictamente append-only sin `UPDATE`/`DELETE`
 *   desde la aplicación ni cron jobs, workers, Redis o colas.
 * - Constante interna/documental: no se expone en esquemas ni respuestas Swagger/OpenAPI.
 */
export const AUDIT_RETENTION_DAYS = 365;

export const MIN_FILTER_STRING_LENGTH = 1;
export const MAX_ACTION_LENGTH = 100;
export const MAX_ENTITY_TYPE_LENGTH = 64;
export const MAX_ENTITY_ID_LENGTH = 128;

export const AUDIT_ACTION_REGEX = /^[a-z0-9._-]+$/i;
export const AUDIT_ENTITY_TYPE_REGEX = /^[A-Za-z0-9_.-]+$/;
export const NO_CONTROL_CHARACTERS_REGEX = /^[^\p{Cc}]+$/u;
export const ISO_8601_WITH_TIMEZONE_REGEX =
  /T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)$/;
export const NON_NEGATIVE_INTEGER_STRING_REGEX = /^\d+$/;

export const TICKET_COMMENT_ADDED_ACTION = 'ticket.comment_added';
export const REDACTED_VALUE = '[REDACTED]';

export const ACCESS_DENIED_MESSAGE = 'Acceso denegado';
export const ORGANIZATION_NOT_FOUND_MESSAGE = 'Organización no encontrada';
export const AUDIT_LOG_NOT_FOUND_MESSAGE =
  'Registro de auditoría no encontrado';
export const FROM_AFTER_TO_MESSAGE =
  "La fecha inicial 'from' no puede ser posterior a 'to'";
export const DATE_RANGE_EXCEEDED_MESSAGE =
  "El rango entre 'from' y 'to' no puede superar los 90 días";
export const INVALID_PAGINATION_OFFSET_MESSAGE =
  'Los parámetros de paginación exceden el rango válido';
export const AUDIT_QUERY_ERROR_MESSAGE =
  'No se pudo procesar la consulta de auditoría';
