import type {
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
} from '@/api/generated';

export const MAINTENANCE_STATUS_LABELS: Record<MaintenanceStatus, string> = {
  SCHEDULED: 'Programada',
  IN_PROGRESS: 'En progreso',
  COMPLETED: 'Completada',
  CANCELLED: 'Cancelada',
};

export const MAINTENANCE_PRIORITY_LABELS: Record<MaintenancePriority, string> =
  {
    LOW: 'Baja',
    MEDIUM: 'Media',
    HIGH: 'Alta',
    URGENT: 'Urgente',
  };

export const MAINTENANCE_FREQUENCY_LABELS: Record<
  MaintenanceFrequency,
  string
> = {
  NONE: 'Única vez',
  WEEKLY: 'Semanal',
  MONTHLY: 'Mensual',
  QUARTERLY: 'Trimestral',
  YEARLY: 'Anual',
};
