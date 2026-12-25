import { Link } from 'react-router';
import { ArrowRightIcon } from 'lucide-react';
import type {
  DashboardMaintenanceSummary,
  MaintenancePriority,
  MaintenanceStatus,
} from '@/api/generated';
import { Badge } from '@/components/ui/badge';
import {
  MAINTENANCE_PRIORITY_LABELS,
  MAINTENANCE_STATUS_LABELS,
} from '@/lib/maintenance-labels';
import { buildMaintenanceLink } from '../lib/dashboard-links';
import {
  DashboardBreakdownCard,
  type DashboardBreakdownItem,
} from './dashboard-breakdown-card';

interface DashboardMaintenanceSectionProps {
  maintenance: DashboardMaintenanceSummary;
  organizationId: string | null;
}

const STATUS_BAR_COLORS: Record<MaintenanceStatus, string> = {
  SCHEDULED: 'bg-blue-500',
  IN_PROGRESS: 'bg-indigo-500',
  COMPLETED: 'bg-emerald-500',
  CANCELLED: 'bg-slate-400',
};

const PRIORITY_BADGE_CLASSES: Record<MaintenancePriority, string> = {
  URGENT: 'border-red-200 bg-red-50 text-red-700',
  HIGH: 'border-orange-200 bg-orange-50 text-orange-700',
  MEDIUM: 'border-amber-200 bg-amber-50 text-amber-700',
  LOW: 'border-slate-200 bg-slate-50 text-slate-700',
};

const MAINTENANCE_STATUS_ORDER: MaintenanceStatus[] = [
  'SCHEDULED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
];

const MAINTENANCE_PRIORITY_ORDER: MaintenancePriority[] = [
  'URGENT',
  'HIGH',
  'MEDIUM',
  'LOW',
];

export function DashboardMaintenanceSection({
  maintenance,
  organizationId,
}: DashboardMaintenanceSectionProps) {
  const items: DashboardBreakdownItem[] = MAINTENANCE_STATUS_ORDER.map(
    (status) => ({
      key: status,
      label: MAINTENANCE_STATUS_LABELS[status],
      count: maintenance.byStatus[status],
      barColorClass: STATUS_BAR_COLORS[status],
    }),
  );

  return (
    <DashboardBreakdownCard
      title="Mantenimiento preventivo"
      description="Estado de tareas programadas y prioridad activa"
      total={maintenance.total}
      items={items}
      headerAction={
        <Link
          to={buildMaintenanceLink({ organizationId })}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          Ver todas
          <ArrowRightIcon className="size-3.5" aria-hidden="true" />
        </Link>
      }
      badges={
        <>
          <Link
            to={buildMaintenanceLink({ organizationId, overdue: 'OVERDUE' })}
          >
            <Badge
              variant="outline"
              className={
                maintenance.overdue > 0
                  ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }
            >
              Vencidas: {maintenance.overdue}
            </Badge>
          </Link>
          <Badge
            variant="outline"
            className="border-blue-200 bg-blue-50 text-blue-700"
          >
            Próx. 7 días: {maintenance.upcoming7d}
          </Badge>
          <Link
            to={buildMaintenanceLink({
              organizationId,
              assignment: 'UNASSIGNED',
            })}
          >
            <Badge
              variant="outline"
              className="border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
            >
              Sin asignar: {maintenance.unassigned}
            </Badge>
          </Link>
        </>
      }
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Prioridad (activas):
          </span>
          {MAINTENANCE_PRIORITY_ORDER.map((priority) => (
            <Badge
              key={priority}
              variant="outline"
              className={PRIORITY_BADGE_CLASSES[priority]}
            >
              {MAINTENANCE_PRIORITY_LABELS[priority]}:{' '}
              {maintenance.byPriority[priority]}
            </Badge>
          ))}
        </div>
      }
      emptyMessage="No hay tareas de mantenimiento registradas en este ámbito."
    />
  );
}
