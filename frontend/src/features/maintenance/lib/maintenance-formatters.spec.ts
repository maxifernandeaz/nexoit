import { describe, expect, it } from 'vitest';
import {
  dateTimeLocalToIsoUtc,
  formatMaintenanceDate,
  formatMaintenanceDateTime,
  formatMaintenanceFrequency,
  formatMaintenancePriority,
  formatMaintenanceStatus,
  isoUtcToDateTimeLocal,
  maintenancePriorityBadgeVariant,
  maintenanceStatusBadgeVariant,
} from './maintenance-formatters';

describe('maintenance-formatters', () => {
  it('formatea etiquetas de estado, prioridad y frecuencia en español', () => {
    expect(formatMaintenanceStatus('SCHEDULED')).toBe('Programada');
    expect(formatMaintenanceStatus('IN_PROGRESS')).toBe('En progreso');
    expect(formatMaintenanceStatus('COMPLETED')).toBe('Completada');
    expect(formatMaintenanceStatus('CANCELLED')).toBe('Cancelada');

    expect(formatMaintenancePriority('LOW')).toBe('Baja');
    expect(formatMaintenancePriority('MEDIUM')).toBe('Media');
    expect(formatMaintenancePriority('HIGH')).toBe('Alta');
    expect(formatMaintenancePriority('URGENT')).toBe('Urgente');

    expect(formatMaintenanceFrequency('NONE')).toBe('Única vez');
    expect(formatMaintenanceFrequency('WEEKLY')).toBe('Semanal');
    expect(formatMaintenanceFrequency('MONTHLY')).toBe('Mensual');
    expect(formatMaintenanceFrequency('QUARTERLY')).toBe('Trimestral');
    expect(formatMaintenanceFrequency('YEARLY')).toBe('Anual');
  });

  it('asigna variantes de badge coherentes por estado y prioridad', () => {
    expect(maintenanceStatusBadgeVariant('SCHEDULED')).toBe('default');
    expect(maintenanceStatusBadgeVariant('IN_PROGRESS')).toBe('warning');
    expect(maintenanceStatusBadgeVariant('COMPLETED')).toBe('active');
    expect(maintenanceStatusBadgeVariant('CANCELLED')).toBe('neutral');

    expect(maintenancePriorityBadgeVariant('LOW')).toBe('neutral');
    expect(maintenancePriorityBadgeVariant('MEDIUM')).toBe('default');
    expect(maintenancePriorityBadgeVariant('HIGH')).toBe('warning');
    expect(maintenancePriorityBadgeVariant('URGENT')).toBe('danger');
  });

  it('formatea fechas inválidas o vacías como —', () => {
    expect(formatMaintenanceDate(null)).toBe('—');
    expect(formatMaintenanceDate('invalid')).toBe('—');
    expect(formatMaintenanceDateTime(undefined)).toBe('—');
    expect(formatMaintenanceDateTime('invalid')).toBe('—');
  });

  it('convierte bidireccionalmente entre datetime-local e ISO 8601 UTC', () => {
    const iso = dateTimeLocalToIsoUtc('2026-12-15T14:30');
    expect(iso).not.toBeNull();
    expect(iso?.endsWith('Z')).toBe(true);

    const roundTrip = isoUtcToDateTimeLocal(iso);
    expect(roundTrip).toBe('2026-12-15T14:30');
  });

  it('rechaza fechas inexistentes o formatos inválidos en dateTimeLocalToIsoUtc', () => {
    expect(dateTimeLocalToIsoUtc('')).toBeNull();
    expect(dateTimeLocalToIsoUtc('2026-02-30T10:00')).toBeNull();
    expect(dateTimeLocalToIsoUtc('2026-12-15')).toBeNull();
    expect(isoUtcToDateTimeLocal('no-es-fecha')).toBe('');
  });
});
