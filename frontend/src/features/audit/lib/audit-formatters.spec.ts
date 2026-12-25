import { describe, expect, it } from 'vitest';
import {
  auditActionBadgeVariant,
  dateTimeLocalToIsoUtc,
  formatAuditAction,
  formatAuditDateTime,
  formatAuditEntityType,
  isValidAuditAction,
  isValidAuditEntityId,
  isValidAuditEntityType,
  isValidUuidV4,
  isoUtcToDateTimeLocal,
  normalizeIsoUtcDateTime,
  validateAuditDateRange,
  validateAuditIsoDateRange,
} from './audit-formatters';

describe('audit-formatters', () => {
  it('formatea acciones y tipos de entidad conocidos en español', () => {
    expect(formatAuditAction('ticket.status_changed')).toBe(
      'Estado de ticket modificado',
    );
    expect(formatAuditAction('accion.desconocida')).toBe('accion.desconocida');
    expect(formatAuditEntityType('MaintenanceTask')).toBe(
      'Tarea de mantenimiento',
    );
    expect(formatAuditEntityType('UnknownType')).toBe('UnknownType');
  });

  it('asigna variantes de badge según la acción', () => {
    expect(auditActionBadgeVariant('ticket.created')).toBe('active');
    expect(auditActionBadgeVariant('ticket.updated')).toBe('default');
    expect(auditActionBadgeVariant('ticket.deleted')).toBe('warning');
    expect(auditActionBadgeVariant('auth.cross_tenant_denied')).toBe('danger');
    expect(auditActionBadgeVariant('auth.logout')).toBe('neutral');
  });

  it('formatea fechas inválidas o vacías como -', () => {
    expect(formatAuditDateTime(null)).toBe('-');
    expect(formatAuditDateTime(undefined)).toBe('-');
    expect(formatAuditDateTime('invalid')).toBe('-');
  });

  it('valida UUID v4, action, entityType y entityId según el contrato', () => {
    expect(isValidUuidV4('11111111-1111-4111-8111-111111111111')).toBe(true);
    expect(isValidUuidV4('not-a-uuid')).toBe(false);

    expect(isValidAuditAction('ticket.status_changed')).toBe(true);
    expect(isValidAuditAction('')).toBe(false);
    expect(isValidAuditAction('bad space')).toBe(false);

    expect(isValidAuditEntityType('MaintenanceTask')).toBe(true);
    expect(isValidAuditEntityType('bad type')).toBe(false);

    expect(isValidAuditEntityId('TKT-0001')).toBe(true);
    expect(isValidAuditEntityId('')).toBe(false);
    expect(isValidAuditEntityId('line\nbreak')).toBe(false);
  });

  it('convierte bidireccionalmente entre datetime-local e ISO 8601 UTC', () => {
    const iso = dateTimeLocalToIsoUtc('2026-12-15T14:30');
    expect(iso).not.toBeNull();
    expect(iso?.endsWith('Z')).toBe(true);

    const roundTrip = isoUtcToDateTimeLocal(iso);
    expect(roundTrip).toBe('2026-12-15T14:30');
  });

  it('rechaza fechas inexistentes o formatos inválidos', () => {
    expect(dateTimeLocalToIsoUtc('')).toBeNull();
    expect(dateTimeLocalToIsoUtc('2026-02-30T10:00')).toBeNull();
    expect(dateTimeLocalToIsoUtc('2026-12-15')).toBeNull();
    expect(isoUtcToDateTimeLocal('no-es-fecha')).toBe('');
  });

  it('valida rango de fechas (ambos requeridos, orden y máximo 90 días)', () => {
    expect(validateAuditDateRange('', '')).toEqual({
      ok: true,
      from: '',
      to: '',
    });

    const onlyFrom = validateAuditDateRange('2026-12-01T00:00', '');
    expect(onlyFrom.ok).toBe(false);

    const inverted = validateAuditDateRange(
      '2026-12-10T10:00',
      '2026-12-01T10:00',
    );
    expect(inverted.ok).toBe(false);

    const tooWide = validateAuditDateRange(
      '2026-01-01T00:00',
      '2026-06-01T00:00',
    );
    expect(tooWide.ok).toBe(false);

    const ok = validateAuditDateRange('2026-12-01T00:00', '2026-12-10T23:59');
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.from.endsWith('Z')).toBe(true);
      expect(ok.to.endsWith('Z')).toBe(true);
      expect(new Date(ok.from).getTime()).toBeLessThanOrEqual(
        new Date(ok.to).getTime(),
      );
    }
  });

  it('normaliza y valida rangos ISO 8601 con zona horaria explícita', () => {
    expect(normalizeIsoUtcDateTime('2026-12-01T10:00:00-03:00')).toBe(
      '2026-12-01T13:00:00.000Z',
    );
    expect(normalizeIsoUtcDateTime('2026-12-01')).toBeNull();
    expect(normalizeIsoUtcDateTime('2026-02-30T10:00:00Z')).toBeNull();

    const validIso = validateAuditIsoDateRange(
      '2026-12-01T13:00:00.000Z',
      '2026-12-10T13:30:00.000Z',
    );
    expect(validIso).toEqual({
      ok: true,
      from: '2026-12-01T13:00:00.000Z',
      to: '2026-12-10T13:30:00.000Z',
    });

    const invertedIso = validateAuditIsoDateRange(
      '2026-12-10T13:30:00.000Z',
      '2026-12-01T13:00:00.000Z',
    );
    expect(invertedIso.ok).toBe(false);

    const tooWideIso = validateAuditIsoDateRange(
      '2026-01-01T00:00:00.000Z',
      '2026-06-01T00:00:00.000Z',
    );
    expect(tooWideIso.ok).toBe(false);
  });
});
