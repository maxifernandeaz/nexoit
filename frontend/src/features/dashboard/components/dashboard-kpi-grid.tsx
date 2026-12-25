import { Link } from 'react-router';
import {
  Building2Icon,
  CalendarClockIcon,
  LaptopIcon,
  TicketIcon,
  UserXIcon,
  type LucideIcon,
} from 'lucide-react';
import type { DashboardResponse } from '@/api/generated';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import {
  buildAssetsLink,
  buildMaintenanceLink,
  buildOrganizationsLink,
  buildTicketsLink,
} from '../lib/dashboard-links';

interface KpiItem {
  key: string;
  label: string;
  value: number;
  detail: string;
  icon: LucideIcon;
  iconContainerClass: string;
  href?: string;
}

interface DashboardKpiGridProps {
  data: DashboardResponse;
  organizationId: string | null;
  canReadOrganizations: boolean;
}

export function DashboardKpiGrid({
  data,
  organizationId,
  canReadOrganizations,
}: DashboardKpiGridProps) {
  const isMspAggregated = data.organizations !== null;

  const items: KpiItem[] =
    isMspAggregated && data.organizations
      ? [
          {
            key: 'organizations',
            label: 'Clientes',
            value: data.organizations.total,
            detail: `${data.organizations.active} activas · ${data.organizations.suspended} suspendidas`,
            icon: Building2Icon,
            iconContainerClass: 'bg-blue-50 text-blue-600',
            href: canReadOrganizations ? buildOrganizationsLink() : undefined,
          },
          {
            key: 'assets',
            label: 'Activos',
            value: data.assets.total,
            detail: `${data.assets.unassigned} sin asignar`,
            icon: LaptopIcon,
            iconContainerClass: 'bg-indigo-50 text-indigo-600',
            href: buildAssetsLink({ organizationId }),
          },
          {
            key: 'tickets',
            label: 'Tickets abiertos',
            value: data.tickets.open,
            detail: `${data.tickets.unassigned} sin asignar · ${data.tickets.total} totales`,
            icon: TicketIcon,
            iconContainerClass: 'bg-emerald-50 text-emerald-600',
            href: buildTicketsLink({ organizationId }),
          },
          {
            key: 'maintenance',
            label: 'Mantenimiento',
            value: data.maintenance.overdue,
            detail: `Vencidas · ${data.maintenance.upcoming7d} próx. 7 días`,
            icon: CalendarClockIcon,
            iconContainerClass:
              data.maintenance.overdue > 0
                ? 'bg-red-50 text-red-600'
                : 'bg-amber-50 text-amber-600',
            href: buildMaintenanceLink({
              organizationId,
              overdue: data.maintenance.overdue > 0 ? 'OVERDUE' : undefined,
            }),
          },
        ]
      : [
          {
            key: 'assets-total',
            label: 'Activos totales',
            value: data.assets.total,
            detail: `${data.assets.byStatus.ACTIVE} activos operativos`,
            icon: LaptopIcon,
            iconContainerClass: 'bg-blue-50 text-blue-600',
            href: buildAssetsLink({ organizationId }),
          },
          {
            key: 'assets-unassigned',
            label: 'Activos sin asignar',
            value: data.assets.unassigned,
            detail: `${data.assets.byStatus.IN_STOCK} en stock`,
            icon: UserXIcon,
            iconContainerClass: 'bg-indigo-50 text-indigo-600',
            href: buildAssetsLink({ organizationId, assignment: 'UNASSIGNED' }),
          },
          {
            key: 'tickets',
            label: 'Tickets abiertos',
            value: data.tickets.open,
            detail: `${data.tickets.unassigned} sin asignar · ${data.tickets.total} totales`,
            icon: TicketIcon,
            iconContainerClass: 'bg-emerald-50 text-emerald-600',
            href: buildTicketsLink({ organizationId }),
          },
          {
            key: 'maintenance',
            label: 'Mantenimiento',
            value: data.maintenance.overdue,
            detail: `Vencidas · ${data.maintenance.upcoming7d} próx. 7 días`,
            icon: CalendarClockIcon,
            iconContainerClass:
              data.maintenance.overdue > 0
                ? 'bg-red-50 text-red-600'
                : 'bg-amber-50 text-amber-600',
            href: buildMaintenanceLink({
              organizationId,
              overdue: data.maintenance.overdue > 0 ? 'OVERDUE' : undefined,
            }),
          },
        ];

  return (
    <section
      aria-label="Indicadores clave de operación"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const cardContent = (
          <CardContent className="flex items-center gap-4 p-5">
            <div
              className={cn(
                'flex size-11 shrink-0 items-center justify-center rounded-full',
                item.iconContainerClass,
              )}
            >
              <Icon className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
                {item.value}
              </p>
              <p className="text-sm font-medium text-foreground">
                {item.label}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {item.detail}
              </p>
            </div>
          </CardContent>
        );

        if (item.href) {
          return (
            <Link
              key={item.key}
              to={item.href}
              className="group block rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Card className="h-full border-border/80 bg-card shadow-xs transition-all group-hover:border-primary/40 group-hover:shadow-sm">
                {cardContent}
              </Card>
            </Link>
          );
        }

        return (
          <Card
            key={item.key}
            className="h-full border-border/80 bg-card shadow-xs"
          >
            {cardContent}
          </Card>
        );
      })}
    </section>
  );
}
