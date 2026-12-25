import {
  MaintenanceStatus,
  TicketStatus,
} from '../../database/entities/enums.js';

export const UPCOMING_WINDOW_DAYS = 7;
export const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
export const UPCOMING_WINDOW_MS = UPCOMING_WINDOW_DAYS * MILLISECONDS_PER_DAY;

export const OPEN_TICKET_STATUSES: readonly TicketStatus[] = [
  TicketStatus.OPEN,
  TicketStatus.IN_PROGRESS,
  TicketStatus.WAITING_CLIENT,
];

export const ACTIVE_MAINTENANCE_STATUSES: readonly MaintenanceStatus[] = [
  MaintenanceStatus.SCHEDULED,
  MaintenanceStatus.IN_PROGRESS,
];

export const ACCESS_DENIED_MESSAGE = 'Acceso denegado';
export const ORGANIZATION_NOT_FOUND_MESSAGE = 'Organización no encontrada';
export const INVALID_ORGANIZATION_ID_MESSAGE =
  'El organizationId debe ser un UUID v4 válido';
export const DASHBOARD_AGGREGATION_ERROR_MESSAGE =
  'No se pudieron procesar las métricas del dashboard';
