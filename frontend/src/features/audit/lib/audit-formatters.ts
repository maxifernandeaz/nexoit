import {
  AUDIT_ACTION_REGEX,
  AUDIT_ENTITY_ID_REGEX,
  AUDIT_ENTITY_TYPE_REGEX,
  MAX_AUDIT_ACTION_LENGTH,
  MAX_AUDIT_DATE_RANGE_MS,
  MAX_AUDIT_ENTITY_ID_LENGTH,
  MAX_AUDIT_ENTITY_TYPE_LENGTH,
} from '@/features/audit/api/audit-api';
import {
  getAuditActionLabel,
  getAuditEntityTypeLabel,
} from '@/lib/audit-labels';

export type AuditBadgeVariant =
  'default' | 'active' | 'warning' | 'neutral' | 'danger';

const DATE_TIME_LOCAL_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

const ISO_WITH_TZ_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatAuditDateTime(value: string | null | undefined): string {
  if (!value) {
    return '-';
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return '-';
  }

  return new Intl.DateTimeFormat('es', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

export function formatAuditAction(action: string): string {
  return getAuditActionLabel(action);
}

export function formatAuditEntityType(entityType: string): string {
  return getAuditEntityTypeLabel(entityType);
}

export function auditActionBadgeVariant(action: string): AuditBadgeVariant {
  if (
    action === 'auth.cross_tenant_denied' ||
    action === 'auth.login_failed' ||
    action === 'auth.refresh_reused' ||
    action === 'user.password_change_failed'
  ) {
    return 'danger';
  }
  if (
    action.endsWith('.deleted') ||
    action.endsWith('.revoked') ||
    action.endsWith('.suspended') ||
    action.endsWith('.deactivated') ||
    action.endsWith('.unassigned')
  ) {
    return 'warning';
  }
  if (
    action.endsWith('.created') ||
    action.endsWith('.accepted') ||
    action.endsWith('.reactivated') ||
    action.endsWith('.completed') ||
    action.endsWith('.succeeded') ||
    action.endsWith('.changed')
  ) {
    return 'active';
  }
  if (
    action.endsWith('.updated') ||
    action.endsWith('.assigned') ||
    action.endsWith('.status_changed') ||
    action.endsWith('.recurred') ||
    action.endsWith('.selected') ||
    action.endsWith('.added')
  ) {
    return 'default';
  }
  if (action === 'auth.logout') {
    return 'neutral';
  }
  return 'neutral';
}

export function auditEntityTypeBadgeVariant(): AuditBadgeVariant {
  return 'neutral';
}

export function isValidUuidV4(value: string): boolean {
  return UUID_V4_REGEX.test(value.trim());
}

export function isValidAuditAction(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= MAX_AUDIT_ACTION_LENGTH &&
    AUDIT_ACTION_REGEX.test(trimmed)
  );
}

export function isValidAuditEntityType(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= MAX_AUDIT_ENTITY_TYPE_LENGTH &&
    AUDIT_ENTITY_TYPE_REGEX.test(trimmed)
  );
}

export function isValidAuditEntityId(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= MAX_AUDIT_ENTITY_ID_LENGTH &&
    AUDIT_ENTITY_ID_REGEX.test(trimmed)
  );
}

/**
 * Convierte un timestamp ISO 8601 UTC a formato `YYYY-MM-DDTHH:mm` en hora local
 * para inputs HTML `<input type="datetime-local">`.
 */
export function isoUtcToDateTimeLocal(iso: string | null | undefined): string {
  if (!iso) {
    return '';
  }

  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }

  const year = parsed.getFullYear();
  const month = padTwo(parsed.getMonth() + 1);
  const day = padTwo(parsed.getDate());
  const hours = padTwo(parsed.getHours());
  const minutes = padTwo(parsed.getMinutes());

  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

/**
 * Convierte un valor `YYYY-MM-DDTHH:mm` (hora local) a ISO 8601 UTC (`...Z`),
 * verificando que la fecha de calendario sea real (sin desbordamiento).
 */
export function dateTimeLocalToIsoUtc(localValue: string): string | null {
  const trimmed = localValue.trim();
  const match = DATE_TIME_LOCAL_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hours = Number(match[4]);
  const minutes = Number(match[5]);
  const seconds = match[6] ? Number(match[6]) : 0;

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hours > 23 ||
    minutes > 59 ||
    seconds > 59
  ) {
    return null;
  }

  const parsed = new Date(year, month - 1, day, hours, minutes, seconds, 0);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day ||
    parsed.getHours() !== hours ||
    parsed.getMinutes() !== minutes ||
    parsed.getSeconds() !== seconds
  ) {
    return null;
  }

  return parsed.toISOString();
}

/**
 * Valida y normaliza un timestamp ISO 8601 estricto con hora y zona horaria
 * explícita (`Z` o `±HH:MM`) a ISO UTC (`...Z`).
 */
export function normalizeIsoUtcDateTime(
  value: string | null | undefined,
): string | null {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  const match = ISO_WITH_TZ_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hours = Number(match[4]);
  const minutes = Number(match[5]);
  const seconds = match[6] ? Number(match[6]) : 0;

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hours > 23 ||
    minutes > 59 ||
    seconds > 59
  ) {
    return null;
  }

  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed.toISOString();
}

export type AuditDateRangeValidationResult =
  { ok: true; from: string; to: string } | { ok: false; error: string };

function validateNormalizedIsoBounds(
  fromIso: string,
  toIso: string,
): AuditDateRangeValidationResult {
  const fromMs = new Date(fromIso).getTime();
  const toMs = new Date(toIso).getTime();

  if (fromMs > toMs) {
    return {
      ok: false,
      error: 'La fecha "Desde" no puede ser posterior a "Hasta".',
    };
  }

  if (toMs - fromMs > MAX_AUDIT_DATE_RANGE_MS) {
    return {
      ok: false,
      error: 'El rango de fechas no puede superar los 90 días.',
    };
  }

  return { ok: true, from: fromIso, to: toIso };
}

function validateAuditDateRangeWithParser(
  fromValue: string,
  toValue: string,
  parseToIso: (value: string) => string | null,
): AuditDateRangeValidationResult {
  const trimmedFrom = fromValue.trim();
  const trimmedTo = toValue.trim();

  if (!trimmedFrom && !trimmedTo) {
    return { ok: true, from: '', to: '' };
  }

  if (!trimmedFrom || !trimmedTo) {
    return {
      ok: false,
      error: 'Para filtrar por fecha debés completar "Desde" y "Hasta".',
    };
  }

  const fromIso = parseToIso(trimmedFrom);
  const toIso = parseToIso(trimmedTo);

  if (!fromIso || !toIso) {
    return {
      ok: false,
      error: 'Las fechas ingresadas no son válidas.',
    };
  }

  return validateNormalizedIsoBounds(fromIso, toIso);
}

export function validateAuditDateRange(
  fromLocal: string,
  toLocal: string,
): AuditDateRangeValidationResult {
  return validateAuditDateRangeWithParser(
    fromLocal,
    toLocal,
    dateTimeLocalToIsoUtc,
  );
}

export function validateAuditIsoDateRange(
  fromIso: string,
  toIso: string,
): AuditDateRangeValidationResult {
  return validateAuditDateRangeWithParser(
    fromIso,
    toIso,
    normalizeIsoUtcDateTime,
  );
}
