import { ConflictException, ForbiddenException } from '@nestjs/common';
import {
  Role,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../../database/entities/enums.js';
import {
  ACCESS_DENIED_MESSAGE,
  CLIENT_ONLY_RESOLVED_TRANSITION_MESSAGE,
  CLOSED_TICKET_IMMUTABLE_MESSAGE,
} from './tickets.constants.js';

export type TicketGeneralField =
  | 'title'
  | 'description'
  | 'priority'
  | 'category'
  | 'assetId';

export type TicketUpdateSnapshot = {
  title: string;
  description: string;
  priority: TicketPriority;
  category: TicketCategory;
  status: TicketStatus;
  assignedToId: string | null;
  assetId: string | null;
};

export type TicketUpdateDiff = {
  isNoOp: boolean;
  changedFields: TicketGeneralField[];
  statusChanged: boolean;
  assigned: boolean;
  unassigned: boolean;
};

const MSP_ALLOWED_TRANSITIONS: Record<
  Exclude<TicketStatus, TicketStatus.CLOSED>,
  ReadonlySet<TicketStatus>
> = {
  [TicketStatus.OPEN]: new Set([
    TicketStatus.OPEN,
    TicketStatus.IN_PROGRESS,
    TicketStatus.WAITING_CLIENT,
    TicketStatus.RESOLVED,
    TicketStatus.CLOSED,
  ]),
  [TicketStatus.IN_PROGRESS]: new Set([
    TicketStatus.IN_PROGRESS,
    TicketStatus.OPEN,
    TicketStatus.WAITING_CLIENT,
    TicketStatus.RESOLVED,
    TicketStatus.CLOSED,
  ]),
  [TicketStatus.WAITING_CLIENT]: new Set([
    TicketStatus.WAITING_CLIENT,
    TicketStatus.OPEN,
    TicketStatus.IN_PROGRESS,
    TicketStatus.RESOLVED,
    TicketStatus.CLOSED,
  ]),
  [TicketStatus.RESOLVED]: new Set([
    TicketStatus.RESOLVED,
    TicketStatus.OPEN,
    TicketStatus.IN_PROGRESS,
    TicketStatus.WAITING_CLIENT,
    TicketStatus.CLOSED,
  ]),
};

export function normalizeRequiredText(value: string): string {
  return value.trim();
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

export function formatTicketCode(ticketNumber: number): string {
  return `TKT-${String(ticketNumber).padStart(4, '0')}`;
}

export function isMspStaffRole(role: Role): boolean {
  return role === Role.MSP_ADMIN || role === Role.MSP_TECHNICIAN;
}

export function isClientRole(role: Role): boolean {
  return role === Role.CLIENT_ADMIN || role === Role.CLIENT_USER;
}

export interface ValidateTicketPatchInput {
  actorRole: Role;
  currentStatus: TicketStatus;
  hasTitle: boolean;
  hasDescription: boolean;
  hasPriority: boolean;
  hasCategory: boolean;
  hasAssignedToId: boolean;
  hasAssetId: boolean;
  nextStatus?: TicketStatus;
}

export function validateTicketPatchPermissionsAndTransition(
  input: ValidateTicketPatchInput,
): void {
  const {
    actorRole,
    currentStatus,
    hasTitle,
    hasDescription,
    hasPriority,
    hasCategory,
    hasAssignedToId,
    hasAssetId,
    nextStatus,
  } = input;

  if (currentStatus === TicketStatus.CLOSED) {
    throw new ConflictException(CLOSED_TICKET_IMMUTABLE_MESSAGE);
  }

  if (isClientRole(actorRole)) {
    const hasNonStatusField =
      hasTitle ||
      hasDescription ||
      hasPriority ||
      hasCategory ||
      hasAssignedToId ||
      hasAssetId;

    if (hasNonStatusField) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    if (
      nextStatus !== undefined &&
      nextStatus !== TicketStatus.CLOSED &&
      nextStatus !== TicketStatus.OPEN
    ) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    if (currentStatus !== TicketStatus.RESOLVED) {
      throw new ConflictException(CLIENT_ONLY_RESOLVED_TRANSITION_MESSAGE);
    }

    return;
  }

  if (isMspStaffRole(actorRole)) {
    if (nextStatus !== undefined) {
      const allowedTargets = MSP_ALLOWED_TRANSITIONS[currentStatus];
      if (!allowedTargets.has(nextStatus)) {
        throw new ConflictException(CLOSED_TICKET_IMMUTABLE_MESSAGE);
      }
    }
    return;
  }

  throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
}

export function resolveTicketStatusTimestamps(params: {
  currentStatus: TicketStatus;
  nextStatus: TicketStatus;
  currentResolvedAt: Date | null;
  currentClosedAt: Date | null;
  now?: Date;
}): { resolvedAt: Date | null; closedAt: Date | null } {
  const {
    currentStatus,
    nextStatus,
    currentResolvedAt,
    currentClosedAt,
    now = new Date(),
  } = params;

  if (nextStatus === currentStatus) {
    return {
      resolvedAt: currentResolvedAt,
      closedAt: currentClosedAt,
    };
  }

  if (nextStatus === TicketStatus.RESOLVED) {
    return {
      resolvedAt: now,
      closedAt: null,
    };
  }

  if (nextStatus === TicketStatus.CLOSED) {
    return {
      resolvedAt: currentResolvedAt,
      closedAt: now,
    };
  }

  if (currentStatus === TicketStatus.RESOLVED) {
    return {
      resolvedAt: null,
      closedAt: null,
    };
  }

  return {
    resolvedAt: currentResolvedAt,
    closedAt: null,
  };
}

const GENERAL_FIELDS: TicketGeneralField[] = [
  'title',
  'description',
  'priority',
  'category',
  'assetId',
];

export function computeTicketUpdateDiff(
  current: TicketUpdateSnapshot,
  next: TicketUpdateSnapshot,
): TicketUpdateDiff {
  const changedFields: TicketGeneralField[] = [];

  for (const field of GENERAL_FIELDS) {
    if (current[field] !== next[field]) {
      changedFields.push(field);
    }
  }

  const statusChanged = current.status !== next.status;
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
    assigned,
    unassigned,
  };
}
