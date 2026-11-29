import { InternalServerErrorException } from '@nestjs/common';
import {
  AssetCategory,
  AssetStatus,
  MaintenancePriority,
  MaintenanceStatus,
  TicketPriority,
  TicketStatus,
} from '../../database/entities/enums.js';
import {
  DASHBOARD_AGGREGATION_ERROR_MESSAGE,
  UPCOMING_WINDOW_MS,
} from './dashboard.constants.js';

export type DashboardScope = 'MSP' | 'CLIENT';

export type DashboardOrganizationsSummary = {
  total: number;
  active: number;
  suspended: number;
};

export type DashboardAssetsByStatus = {
  ACTIVE: number;
  IN_STOCK: number;
  IN_MAINTENANCE: number;
  RETIRED: number;
};

export type DashboardAssetsByCategory = {
  WORKSTATION: number;
  LAPTOP: number;
  SERVER: number;
  NETWORK: number;
  PRINTER: number;
  PERIPHERAL: number;
  MOBILE: number;
  OTHER: number;
};

export type DashboardAssetsSummary = {
  total: number;
  unassigned: number;
  byStatus: DashboardAssetsByStatus;
  byCategory: DashboardAssetsByCategory;
};

export type DashboardTicketsByStatus = {
  OPEN: number;
  IN_PROGRESS: number;
  WAITING_CLIENT: number;
  RESOLVED: number;
  CLOSED: number;
};

export type DashboardTicketsByPriority = {
  LOW: number;
  MEDIUM: number;
  HIGH: number;
  URGENT: number;
};

export type DashboardTicketsSummary = {
  total: number;
  open: number;
  unassigned: number;
  byStatus: DashboardTicketsByStatus;
  byPriority: DashboardTicketsByPriority;
};

export type DashboardMaintenanceByStatus = {
  SCHEDULED: number;
  IN_PROGRESS: number;
  COMPLETED: number;
  CANCELLED: number;
};

export type DashboardMaintenanceByPriority = {
  LOW: number;
  MEDIUM: number;
  HIGH: number;
  URGENT: number;
};

export type DashboardMaintenanceSummary = {
  total: number;
  overdue: number;
  upcoming7d: number;
  unassigned: number;
  byStatus: DashboardMaintenanceByStatus;
  byPriority: DashboardMaintenanceByPriority;
};

export type RawOrganizationsSummaryRow = {
  total?: unknown;
  active?: unknown;
  suspended?: unknown;
};

export type RawAssetsSummaryRow = {
  total?: unknown;
  unassigned?: unknown;
  status_active?: unknown;
  status_in_stock?: unknown;
  status_in_maintenance?: unknown;
  status_retired?: unknown;
  category_workstation?: unknown;
  category_laptop?: unknown;
  category_server?: unknown;
  category_network?: unknown;
  category_printer?: unknown;
  category_peripheral?: unknown;
  category_mobile?: unknown;
  category_other?: unknown;
};

export type RawTicketsSummaryRow = {
  total?: unknown;
  open?: unknown;
  unassigned?: unknown;
  status_open?: unknown;
  status_in_progress?: unknown;
  status_waiting_client?: unknown;
  status_resolved?: unknown;
  status_closed?: unknown;
  priority_low?: unknown;
  priority_medium?: unknown;
  priority_high?: unknown;
  priority_urgent?: unknown;
};

export type RawMaintenanceSummaryRow = {
  total?: unknown;
  overdue?: unknown;
  upcoming_7d?: unknown;
  unassigned?: unknown;
  status_scheduled?: unknown;
  status_in_progress?: unknown;
  status_completed?: unknown;
  status_cancelled?: unknown;
  priority_low?: unknown;
  priority_medium?: unknown;
  priority_high?: unknown;
  priority_urgent?: unknown;
};

const NON_NEGATIVE_INTEGER_STRING_REGEX = /^\d+$/;

/**
 * Calcula el límite superior exacto (now + 7 días) en UTC para upcoming7d.
 */
export function computeUpcomingWindowEnd(now: Date): Date {
  return new Date(now.getTime() + UPCOMING_WINDOW_MS);
}

/**
 * Convierte de forma estricta un contador crudo de PostgreSQL (COUNT(*))
 * a entero no negativo dentro del rango seguro de JavaScript, sin cast ::int en SQL.
 */
export function toNonNegativeInt(rawValue: unknown): number {
  if (typeof rawValue === 'number') {
    if (!Number.isSafeInteger(rawValue) || rawValue < 0) {
      throw new InternalServerErrorException(
        DASHBOARD_AGGREGATION_ERROR_MESSAGE,
      );
    }
    return rawValue === 0 ? 0 : rawValue;
  }

  if (typeof rawValue === 'string') {
    if (!NON_NEGATIVE_INTEGER_STRING_REGEX.test(rawValue)) {
      throw new InternalServerErrorException(
        DASHBOARD_AGGREGATION_ERROR_MESSAGE,
      );
    }

    const parsed = Number(rawValue);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      throw new InternalServerErrorException(
        DASHBOARD_AGGREGATION_ERROR_MESSAGE,
      );
    }

    return parsed;
  }

  throw new InternalServerErrorException(DASHBOARD_AGGREGATION_ERROR_MESSAGE);
}

function readOptionalCount(rawValue: unknown): number {
  if (rawValue === undefined) {
    return 0;
  }
  return toNonNegativeInt(rawValue);
}

export function mapOrganizationsSummary(
  row?: RawOrganizationsSummaryRow | null,
): DashboardOrganizationsSummary {
  return {
    total: readOptionalCount(row?.total),
    active: readOptionalCount(row?.active),
    suspended: readOptionalCount(row?.suspended),
  };
}

export function mapAssetsSummary(
  row?: RawAssetsSummaryRow | null,
): DashboardAssetsSummary {
  return {
    total: readOptionalCount(row?.total),
    unassigned: readOptionalCount(row?.unassigned),
    byStatus: {
      [AssetStatus.ACTIVE]: readOptionalCount(row?.status_active),
      [AssetStatus.IN_STOCK]: readOptionalCount(row?.status_in_stock),
      [AssetStatus.IN_MAINTENANCE]: readOptionalCount(
        row?.status_in_maintenance,
      ),
      [AssetStatus.RETIRED]: readOptionalCount(row?.status_retired),
    },
    byCategory: {
      [AssetCategory.WORKSTATION]: readOptionalCount(row?.category_workstation),
      [AssetCategory.LAPTOP]: readOptionalCount(row?.category_laptop),
      [AssetCategory.SERVER]: readOptionalCount(row?.category_server),
      [AssetCategory.NETWORK]: readOptionalCount(row?.category_network),
      [AssetCategory.PRINTER]: readOptionalCount(row?.category_printer),
      [AssetCategory.PERIPHERAL]: readOptionalCount(row?.category_peripheral),
      [AssetCategory.MOBILE]: readOptionalCount(row?.category_mobile),
      [AssetCategory.OTHER]: readOptionalCount(row?.category_other),
    },
  };
}

export function mapTicketsSummary(
  row?: RawTicketsSummaryRow | null,
): DashboardTicketsSummary {
  return {
    total: readOptionalCount(row?.total),
    open: readOptionalCount(row?.open),
    unassigned: readOptionalCount(row?.unassigned),
    byStatus: {
      [TicketStatus.OPEN]: readOptionalCount(row?.status_open),
      [TicketStatus.IN_PROGRESS]: readOptionalCount(row?.status_in_progress),
      [TicketStatus.WAITING_CLIENT]: readOptionalCount(
        row?.status_waiting_client,
      ),
      [TicketStatus.RESOLVED]: readOptionalCount(row?.status_resolved),
      [TicketStatus.CLOSED]: readOptionalCount(row?.status_closed),
    },
    byPriority: {
      [TicketPriority.LOW]: readOptionalCount(row?.priority_low),
      [TicketPriority.MEDIUM]: readOptionalCount(row?.priority_medium),
      [TicketPriority.HIGH]: readOptionalCount(row?.priority_high),
      [TicketPriority.URGENT]: readOptionalCount(row?.priority_urgent),
    },
  };
}

export function mapMaintenanceSummary(
  row?: RawMaintenanceSummaryRow | null,
): DashboardMaintenanceSummary {
  return {
    total: readOptionalCount(row?.total),
    overdue: readOptionalCount(row?.overdue),
    upcoming7d: readOptionalCount(row?.upcoming_7d),
    unassigned: readOptionalCount(row?.unassigned),
    byStatus: {
      [MaintenanceStatus.SCHEDULED]: readOptionalCount(row?.status_scheduled),
      [MaintenanceStatus.IN_PROGRESS]: readOptionalCount(
        row?.status_in_progress,
      ),
      [MaintenanceStatus.COMPLETED]: readOptionalCount(row?.status_completed),
      [MaintenanceStatus.CANCELLED]: readOptionalCount(row?.status_cancelled),
    },
    byPriority: {
      [MaintenancePriority.LOW]: readOptionalCount(row?.priority_low),
      [MaintenancePriority.MEDIUM]: readOptionalCount(row?.priority_medium),
      [MaintenancePriority.HIGH]: readOptionalCount(row?.priority_high),
      [MaintenancePriority.URGENT]: readOptionalCount(row?.priority_urgent),
    },
  };
}
