import { Link } from 'react-router';
import { ArrowRightIcon, InfoIcon } from 'lucide-react';
import type {
  DashboardTicketsSummary,
  TicketPriority,
  TicketStatus,
} from '@/api/generated';
import { Badge } from '@/components/ui/badge';
import {
  TICKET_PRIORITY_LABELS,
  TICKET_STATUS_LABELS,
} from '@/lib/ticket-labels';
import { buildTicketsLink } from '../lib/dashboard-links';
import {
  DashboardBreakdownCard,
  type DashboardBreakdownItem,
} from './dashboard-breakdown-card';

interface DashboardTicketsSectionProps {
  tickets: DashboardTicketsSummary;
  organizationId: string | null;
  isClientUser: boolean;
}

const STATUS_BAR_COLORS: Record<TicketStatus, string> = {
  OPEN: 'bg-blue-500',
  IN_PROGRESS: 'bg-indigo-500',
  WAITING_CLIENT: 'bg-amber-500',
  RESOLVED: 'bg-emerald-500',
  CLOSED: 'bg-slate-400',
};

const PRIORITY_BADGE_CLASSES: Record<TicketPriority, string> = {
  URGENT: 'border-red-200 bg-red-50 text-red-700',
  HIGH: 'border-orange-200 bg-orange-50 text-orange-700',
  MEDIUM: 'border-amber-200 bg-amber-50 text-amber-700',
  LOW: 'border-slate-200 bg-slate-50 text-slate-700',
};

const TICKET_STATUS_ORDER: TicketStatus[] = [
  'OPEN',
  'IN_PROGRESS',
  'WAITING_CLIENT',
  'RESOLVED',
  'CLOSED',
];

const TICKET_PRIORITY_ORDER: TicketPriority[] = [
  'URGENT',
  'HIGH',
  'MEDIUM',
  'LOW',
];

export function DashboardTicketsSection({
  tickets,
  organizationId,
  isClientUser,
}: DashboardTicketsSectionProps) {
  const items: DashboardBreakdownItem[] = TICKET_STATUS_ORDER.map((status) => ({
    key: status,
    label: TICKET_STATUS_LABELS[status],
    count: tickets.byStatus[status],
    barColorClass: STATUS_BAR_COLORS[status],
    href: buildTicketsLink({ organizationId, status }),
  }));

  return (
    <DashboardBreakdownCard
      title="Tickets de soporte"
      description="Distribución por estado y prioridad de tickets abiertos"
      total={tickets.total}
      items={items}
      headerAction={
        <Link
          to={buildTicketsLink({ organizationId })}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          Ver todos
          <ArrowRightIcon className="size-3.5" aria-hidden="true" />
        </Link>
      }
      badges={
        <>
          <Badge variant="secondary">Abiertos: {tickets.open}</Badge>
          <Link
            to={buildTicketsLink({ organizationId, assignment: 'UNASSIGNED' })}
          >
            <Badge
              variant="outline"
              className="border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
            >
              Sin asignar: {tickets.unassigned}
            </Badge>
          </Link>
        </>
      }
      footer={
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Prioridad (abiertos):
            </span>
            {TICKET_PRIORITY_ORDER.map((priority) => (
              <Badge
                key={priority}
                variant="outline"
                className={PRIORITY_BADGE_CLASSES[priority]}
              >
                {TICKET_PRIORITY_LABELS[priority]}:{' '}
                {tickets.byPriority[priority]}
              </Badge>
            ))}
          </div>
          {isClientUser ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <InfoIcon className="size-3.5 shrink-0" aria-hidden="true" />
              Los contadores reflejan únicamente tus tickets solicitados.
            </p>
          ) : null}
        </div>
      }
      emptyMessage="No hay tickets registrados en este ámbito."
    />
  );
}
