import { describe, expect, it } from 'vitest';
import {
  formatTicketCategory,
  formatTicketDate,
  formatTicketDateTime,
  formatTicketPriority,
  formatTicketStatus,
  ticketPriorityBadgeVariant,
  ticketStatusBadgeVariant,
} from './ticket-formatters';

describe('ticket-formatters', () => {
  it('formatea estados, prioridades y categorías en español', () => {
    expect(formatTicketStatus('OPEN')).toBe('Abierto');
    expect(formatTicketStatus('IN_PROGRESS')).toBe('En progreso');
    expect(formatTicketStatus('WAITING_CLIENT')).toBe('Esperando cliente');
    expect(formatTicketStatus('RESOLVED')).toBe('Resuelto');
    expect(formatTicketStatus('CLOSED')).toBe('Cerrado');

    expect(formatTicketPriority('LOW')).toBe('Baja');
    expect(formatTicketPriority('MEDIUM')).toBe('Media');
    expect(formatTicketPriority('HIGH')).toBe('Alta');
    expect(formatTicketPriority('URGENT')).toBe('Urgente');

    expect(formatTicketCategory('HARDWARE')).toBe('Hardware');
    expect(formatTicketCategory('SOFTWARE')).toBe('Software');
    expect(formatTicketCategory('NETWORK')).toBe('Red');
    expect(formatTicketCategory('ACCESS')).toBe('Accesos');
    expect(formatTicketCategory('OTHER')).toBe('Otro');
  });

  it('resuelve variantes de badge consistentes', () => {
    expect(ticketStatusBadgeVariant('OPEN')).toBe('default');
    expect(ticketStatusBadgeVariant('IN_PROGRESS')).toBe('warning');
    expect(ticketStatusBadgeVariant('RESOLVED')).toBe('active');
    expect(ticketStatusBadgeVariant('CLOSED')).toBe('neutral');

    expect(ticketPriorityBadgeVariant('LOW')).toBe('neutral');
    expect(ticketPriorityBadgeVariant('MEDIUM')).toBe('default');
    expect(ticketPriorityBadgeVariant('HIGH')).toBe('warning');
    expect(ticketPriorityBadgeVariant('URGENT')).toBe('danger');
  });

  it('formatea fechas válidas y devuelve guion ante valores nulos o inválidos', () => {
    expect(formatTicketDate(null)).toBe('—');
    expect(formatTicketDate('invalid-date')).toBe('—');
    expect(formatTicketDate('2026-12-10T15:30:00.000Z')).not.toBe('—');

    expect(formatTicketDateTime(undefined)).toBe('—');
    expect(formatTicketDateTime('invalid')).toBe('—');
    expect(formatTicketDateTime('2026-12-10T15:30:00.000Z')).not.toBe('—');
  });
});
