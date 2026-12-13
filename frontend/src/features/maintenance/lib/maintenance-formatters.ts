import type {
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
} from '@/api/generated';
import {
  MAINTENANCE_FREQUENCY_LABELS,
  MAINTENANCE_PRIORITY_LABELS,
  MAINTENANCE_STATUS_LABELS,
} from '@/lib/maintenance-labels';

export type MaintenanceBadgeVariant =
  | 'default'
  | 'active'
  | 'warning'
  | 'neutral'
  | 'danger';

const DATE_TIME_LOCAL_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatMaintenanceStatus(status: MaintenanceStatus): string {
  return MAINTENANCE_STATUS_LABELS[status];
}

export function formatMaintenancePriority(
  priority: MaintenancePriority,
): string {
  return MAINTENANCE_PRIORITY_LABELS[priority];
}

export function formatMaintenanceFrequency(
  frequency: MaintenanceFrequency,
): string {
  return MAINTENANCE_FREQUENCY_LABELS[frequency];
}

export function maintenanceStatusBadgeVariant(
  status: MaintenanceStatus,
): MaintenanceBadgeVariant {
  switch (status) {
    case 'SCHEDULED':
      return 'default';
    case 'IN_PROGRESS':
      return 'warning';
    case 'COMPLETED':
      return 'active';
    case 'CANCELLED':
      return 'neutral';
  }
}

export function maintenancePriorityBadgeVariant(
  priority: MaintenancePriority,
): MaintenanceBadgeVariant {
  switch (priority) {
    case 'LOW':
      return 'neutral';
    case 'MEDIUM':
      return 'default';
    case 'HIGH':
      return 'warning';
    case 'URGENT':
      return 'danger';
  }
}

export function formatMaintenanceDate(
  value: string | null | undefined,
): string {
  if (!value) {
    return '—';
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return '—';
  }

  return new Intl.DateTimeFormat('es', { dateStyle: 'medium' }).format(parsed);
}

export function formatMaintenanceDateTime(
  value: string | null | undefined,
): string {
  if (!value) {
    return '—';
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return '—';
  }

  return new Intl.DateTimeFormat('es', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

/**
 * Convierte un timestamp ISO 8601 UTC a formato `YYYY-MM-DDTHH:mm` en hora local
 * para inputs HTML `<input type="datetime-local">`.
 */
export function isoUtcToDateTimeLocal(
  iso: string | null | undefined,
): string {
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
