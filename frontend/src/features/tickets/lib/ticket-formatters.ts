import type {
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '@/api/generated';
import {
  TICKET_CATEGORY_LABELS,
  TICKET_PRIORITY_LABELS,
  TICKET_STATUS_LABELS,
} from '@/lib/ticket-labels';

export type TicketBadgeVariant =
  | 'default'
  | 'active'
  | 'warning'
  | 'neutral'
  | 'danger';

export function formatTicketStatus(status: TicketStatus): string {
  return TICKET_STATUS_LABELS[status];
}

export function formatTicketPriority(priority: TicketPriority): string {
  return TICKET_PRIORITY_LABELS[priority];
}

export function formatTicketCategory(category: TicketCategory): string {
  return TICKET_CATEGORY_LABELS[category];
}

export function ticketStatusBadgeVariant(
  status: TicketStatus,
): TicketBadgeVariant {
  switch (status) {
    case 'OPEN':
      return 'default';
    case 'IN_PROGRESS':
      return 'warning';
    case 'WAITING_CLIENT':
      return 'neutral';
    case 'RESOLVED':
      return 'active';
    case 'CLOSED':
      return 'neutral';
  }
}

export function ticketPriorityBadgeVariant(
  priority: TicketPriority,
): TicketBadgeVariant {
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

export function formatTicketDate(value: string | null | undefined): string {
  if (!value) {
    return '—';
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return '—';
  }

  return new Intl.DateTimeFormat('es', { dateStyle: 'medium' }).format(parsed);
}

export function formatTicketDateTime(value: string | null | undefined): string {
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
