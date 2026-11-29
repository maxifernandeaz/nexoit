import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
  Role,
} from '../../database/entities/enums.js';
import {
  CANCELLATION_REASON_ONLY_WHEN_CANCELLED_MESSAGE,
  COMPLETION_NOTES_ONLY_WHEN_COMPLETED_MESSAGE,
  SCHEDULED_AT_EDIT_ONLY_WHEN_SCHEDULED_MESSAGE,
  TERMINAL_MAINTENANCE_TASK_IMMUTABLE_MESSAGE,
} from './maintenance.constants.js';

export type MaintenanceGeneralField =
  | 'title'
  | 'description'
  | 'priority'
  | 'frequency'
  | 'scheduledAt'
  | 'assetId'
  | 'completionNotes'
  | 'cancellationReason';

export type MaintenanceUpdateSnapshot = {
  title: string;
  description: string | null;
  priority: MaintenancePriority;
  frequency: MaintenanceFrequency;
  status: MaintenanceStatus;
  scheduledAt: Date;
  assignedToId: string | null;
  assetId: string | null;
  completionNotes: string | null;
  cancellationReason: string | null;
};

export type MaintenanceUpdateDiff = {
  isNoOp: boolean;
  changedFields: MaintenanceGeneralField[];
  statusChanged: boolean;
  transitionedToCompleted: boolean;
  shouldRecur: boolean;
  assigned: boolean;
  unassigned: boolean;
};

type ActiveMaintenanceStatus = Exclude<
  MaintenanceStatus,
  MaintenanceStatus.COMPLETED | MaintenanceStatus.CANCELLED
>;

const ALLOWED_TRANSITIONS: Record<
  ActiveMaintenanceStatus,
  ReadonlySet<MaintenanceStatus>
> = {
  [MaintenanceStatus.SCHEDULED]: new Set([
    MaintenanceStatus.SCHEDULED,
    MaintenanceStatus.IN_PROGRESS,
    MaintenanceStatus.COMPLETED,
    MaintenanceStatus.CANCELLED,
  ]),
  [MaintenanceStatus.IN_PROGRESS]: new Set([
    MaintenanceStatus.IN_PROGRESS,
    MaintenanceStatus.SCHEDULED,
    MaintenanceStatus.COMPLETED,
    MaintenanceStatus.CANCELLED,
  ]),
};

const DAYS_IN_WEEK = 7;

export function normalizeRequiredText(value: string): string {
  return value.trim();
}

export function normalizeNullableText(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function normalizeSearchTerm(
  value: string | undefined,
): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

export function formatMaintenanceCode(taskNumber: number): string {
  return `MNT-${String(taskNumber).padStart(4, '0')}`;
}

export function isMspStaffRole(role: Role): boolean {
  return role === Role.MSP_ADMIN || role === Role.MSP_TECHNICIAN;
}

export function isClientRole(role: Role): boolean {
  return role === Role.CLIENT_ADMIN || role === Role.CLIENT_USER;
}

export function isTerminalMaintenanceStatus(
  status: MaintenanceStatus,
): boolean {
  return (
    status === MaintenanceStatus.COMPLETED ||
    status === MaintenanceStatus.CANCELLED
  );
}

/**
 * Valida la transición de estado de una tarea de mantenimiento y devuelve
 * el estado resultante. Los estados COMPLETED y CANCELLED son estrictamente terminales.
 */
export function resolveAndValidateMaintenanceStatus(
  currentStatus: MaintenanceStatus,
  requestedStatus?: MaintenanceStatus,
): MaintenanceStatus {
  if (isTerminalMaintenanceStatus(currentStatus)) {
    throw new ConflictException(TERMINAL_MAINTENANCE_TASK_IMMUTABLE_MESSAGE);
  }

  const targetStatus = requestedStatus ?? currentStatus;
  const activeCurrentStatus = currentStatus as ActiveMaintenanceStatus;

  if (!ALLOWED_TRANSITIONS[activeCurrentStatus].has(targetStatus)) {
    throw new ConflictException(TERMINAL_MAINTENANCE_TASK_IMMUTABLE_MESSAGE);
  }

  return targetStatus;
}

/**
 * Restringe la edición de scheduledAt únicamente cuando el estado resultante es SCHEDULED.
 */
export function validateScheduledAtEdit(params: {
  currentScheduledAt: Date;
  nextScheduledAt?: Date;
  targetStatus: MaintenanceStatus;
}): void {
  const { currentScheduledAt, nextScheduledAt, targetStatus } = params;

  if (
    nextScheduledAt !== undefined &&
    nextScheduledAt.getTime() !== currentScheduledAt.getTime() &&
    targetStatus !== MaintenanceStatus.SCHEDULED
  ) {
    throw new ConflictException(SCHEDULED_AT_EDIT_ONLY_WHEN_SCHEDULED_MESSAGE);
  }
}

/**
 * Valida la coherencia entre notas de cierre/cancelación y el estado resultante.
 */
export function validateMaintenanceNotesForTargetStatus(params: {
  targetStatus: MaintenanceStatus;
  completionNotes?: string | null;
  cancellationReason?: string | null;
}): void {
  const { targetStatus, completionNotes, cancellationReason } = params;

  if (
    completionNotes !== undefined &&
    completionNotes !== null &&
    targetStatus !== MaintenanceStatus.COMPLETED
  ) {
    throw new BadRequestException(COMPLETION_NOTES_ONLY_WHEN_COMPLETED_MESSAGE);
  }

  if (
    cancellationReason !== undefined &&
    cancellationReason !== null &&
    targetStatus !== MaintenanceStatus.CANCELLED
  ) {
    throw new BadRequestException(
      CANCELLATION_REASON_ONLY_WHEN_CANCELLED_MESSAGE,
    );
  }
}

export function resolveMaintenanceStatusTimestamps(params: {
  currentStatus: MaintenanceStatus;
  targetStatus: MaintenanceStatus;
  currentStartedAt: Date | null;
  currentCompletedAt: Date | null;
  currentCancelledAt: Date | null;
  now?: Date;
}): {
  startedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
} {
  const {
    currentStatus,
    targetStatus,
    currentStartedAt,
    currentCompletedAt,
    currentCancelledAt,
    now = new Date(),
  } = params;

  if (targetStatus === currentStatus) {
    return {
      startedAt: currentStartedAt,
      completedAt: currentCompletedAt,
      cancelledAt: currentCancelledAt,
    };
  }

  if (targetStatus === MaintenanceStatus.IN_PROGRESS) {
    return {
      startedAt: now,
      completedAt: null,
      cancelledAt: null,
    };
  }

  if (targetStatus === MaintenanceStatus.SCHEDULED) {
    return {
      startedAt: null,
      completedAt: null,
      cancelledAt: null,
    };
  }

  if (targetStatus === MaintenanceStatus.COMPLETED) {
    return {
      startedAt: currentStartedAt,
      completedAt: now,
      cancelledAt: null,
    };
  }

  return {
    startedAt: currentStartedAt,
    completedAt: null,
    cancelledAt: now,
  };
}

function getDaysInUtcMonth(year: number, monthZeroBased: number): number {
  return new Date(Date.UTC(year, monthZeroBased + 1, 0)).getUTCDate();
}

function addUtcMonthsWithClamping(date: Date, monthsToAdd: number): Date {
  const sourceYear = date.getUTCFullYear();
  const sourceMonth = date.getUTCMonth();
  const sourceDay = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = date.getUTCSeconds();
  const milliseconds = date.getUTCMilliseconds();

  const totalMonths = sourceYear * 12 + sourceMonth + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = totalMonths % 12;
  const maxDayInTargetMonth = getDaysInUtcMonth(targetYear, targetMonth);
  const targetDay = Math.min(sourceDay, maxDayInTargetMonth);

  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      targetDay,
      hours,
      minutes,
      seconds,
      milliseconds,
    ),
  );
}

/**
 * Calcula de forma determinística en UTC la próxima fecha programada para una
 * tarea recurrente, aplicando clamping al último día del mes destino cuando corresponde.
 */
export function computeNextScheduledAt(
  scheduledAt: Date,
  frequency: MaintenanceFrequency,
): Date | null {
  switch (frequency) {
    case MaintenanceFrequency.NONE:
      return null;
    case MaintenanceFrequency.WEEKLY:
      return new Date(
        Date.UTC(
          scheduledAt.getUTCFullYear(),
          scheduledAt.getUTCMonth(),
          scheduledAt.getUTCDate() + DAYS_IN_WEEK,
          scheduledAt.getUTCHours(),
          scheduledAt.getUTCMinutes(),
          scheduledAt.getUTCSeconds(),
          scheduledAt.getUTCMilliseconds(),
        ),
      );
    case MaintenanceFrequency.MONTHLY:
      return addUtcMonthsWithClamping(scheduledAt, 1);
    case MaintenanceFrequency.QUARTERLY:
      return addUtcMonthsWithClamping(scheduledAt, 3);
    case MaintenanceFrequency.YEARLY:
      return addUtcMonthsWithClamping(scheduledAt, 12);
  }
}

export function isMaintenanceTaskOverdue(
  status: MaintenanceStatus,
  scheduledAt: Date,
  now: Date,
): boolean {
  return (
    (status === MaintenanceStatus.SCHEDULED ||
      status === MaintenanceStatus.IN_PROGRESS) &&
    scheduledAt.getTime() < now.getTime()
  );
}

const GENERAL_TEXT_OR_ENUM_FIELDS: Exclude<
  MaintenanceGeneralField,
  'scheduledAt'
>[] = [
  'title',
  'description',
  'priority',
  'frequency',
  'assetId',
  'completionNotes',
  'cancellationReason',
];

export function computeMaintenanceUpdateDiff(
  current: MaintenanceUpdateSnapshot,
  next: MaintenanceUpdateSnapshot,
): MaintenanceUpdateDiff {
  const changedFields: MaintenanceGeneralField[] = [];

  for (const field of GENERAL_TEXT_OR_ENUM_FIELDS) {
    if (current[field] !== next[field]) {
      changedFields.push(field);
    }
  }

  if (current.scheduledAt.getTime() !== next.scheduledAt.getTime()) {
    changedFields.push('scheduledAt');
  }

  const statusChanged = current.status !== next.status;
  const transitionedToCompleted =
    statusChanged && next.status === MaintenanceStatus.COMPLETED;
  const shouldRecur =
    transitionedToCompleted && next.frequency !== MaintenanceFrequency.NONE;
  const assigned =
    next.assignedToId !== null && current.assignedToId !== next.assignedToId;
  const unassigned =
    current.assignedToId !== null && next.assignedToId === null;

  const isNoOp =
    changedFields.length === 0 &&
    !statusChanged &&
    current.assignedToId === next.assignedToId;

  return {
    isNoOp,
    changedFields,
    statusChanged,
    transitionedToCompleted,
    shouldRecur,
    assigned,
    unassigned,
  };
}
