import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
  Role,
} from '../../database/entities/enums.js';
import {
  type MaintenanceUpdateSnapshot,
  computeMaintenanceUpdateDiff,
  computeNextScheduledAt,
  formatMaintenanceCode,
  isClientRole,
  isMaintenanceTaskOverdue,
  isMspStaffRole,
  isTerminalMaintenanceStatus,
  normalizeNullableText,
  normalizeRequiredText,
  normalizeSearchTerm,
  resolveAndValidateMaintenanceStatus,
  resolveMaintenanceStatusTimestamps,
  validateMaintenanceNotesForTargetStatus,
  validateScheduledAtEdit,
} from './maintenance-rules.js';

describe('maintenance-rules', () => {
  describe('formateo, normalización y roles', () => {
    it('formatMaintenanceCode formatea taskNumber con 4 dígitos mínimo', () => {
      expect(formatMaintenanceCode(1)).toBe('MNT-0001');
      expect(formatMaintenanceCode(42)).toBe('MNT-0042');
      expect(formatMaintenanceCode(9999)).toBe('MNT-9999');
      expect(formatMaintenanceCode(10000)).toBe('MNT-10000');
    });

    it('normaliza textos requeridos, anulables y términos de búsqueda', () => {
      expect(normalizeRequiredText('  Limpieza de rack  ')).toBe(
        'Limpieza de rack',
      );
      expect(normalizeNullableText(undefined)).toBeUndefined();
      expect(normalizeNullableText(null)).toBeNull();
      expect(normalizeNullableText('')).toBeNull();
      expect(normalizeNullableText('   \t\n ')).toBeNull();
      expect(normalizeNullableText('  Nota de revisión  ')).toBe(
        'Nota de revisión',
      );

      expect(normalizeSearchTerm(undefined)).toBeUndefined();
      expect(normalizeSearchTerm('')).toBeUndefined();
      expect(normalizeSearchTerm('   \t ')).toBeUndefined();
      expect(normalizeSearchTerm('  MNT-0001  ')).toBe('MNT-0001');
    });

    it('clasifica correctamente roles MSP, CLIENT y estados terminales', () => {
      expect(isMspStaffRole(Role.MSP_ADMIN)).toBe(true);
      expect(isMspStaffRole(Role.MSP_TECHNICIAN)).toBe(true);
      expect(isMspStaffRole(Role.CLIENT_ADMIN)).toBe(false);
      expect(isMspStaffRole(Role.CLIENT_USER)).toBe(false);
      expect(isMspStaffRole(Role.PLATFORM_ADMIN)).toBe(false);

      expect(isClientRole(Role.CLIENT_ADMIN)).toBe(true);
      expect(isClientRole(Role.CLIENT_USER)).toBe(true);
      expect(isClientRole(Role.MSP_ADMIN)).toBe(false);

      expect(isTerminalMaintenanceStatus(MaintenanceStatus.SCHEDULED)).toBe(
        false,
      );
      expect(isTerminalMaintenanceStatus(MaintenanceStatus.IN_PROGRESS)).toBe(
        false,
      );
      expect(isTerminalMaintenanceStatus(MaintenanceStatus.COMPLETED)).toBe(
        true,
      );
      expect(isTerminalMaintenanceStatus(MaintenanceStatus.CANCELLED)).toBe(
        true,
      );
    });
  });

  describe('resolveAndValidateMaintenanceStatus', () => {
    it('permite toda la matriz de transiciones válidas desde SCHEDULED e IN_PROGRESS', () => {
      const activeStatuses = [
        MaintenanceStatus.SCHEDULED,
        MaintenanceStatus.IN_PROGRESS,
      ] as const;
      const allTargets = [
        MaintenanceStatus.SCHEDULED,
        MaintenanceStatus.IN_PROGRESS,
        MaintenanceStatus.COMPLETED,
        MaintenanceStatus.CANCELLED,
      ] as const;

      for (const current of activeStatuses) {
        expect(resolveAndValidateMaintenanceStatus(current, undefined)).toBe(
          current,
        );
        for (const target of allTargets) {
          expect(resolveAndValidateMaintenanceStatus(current, target)).toBe(
            target,
          );
        }
      }
    });

    it('rechaza con 409 Conflict cualquier PATCH cuando el estado actual es COMPLETED o CANCELLED', () => {
      const terminalStatuses = [
        MaintenanceStatus.COMPLETED,
        MaintenanceStatus.CANCELLED,
      ] as const;
      const requestedTargets = [
        undefined,
        MaintenanceStatus.SCHEDULED,
        MaintenanceStatus.IN_PROGRESS,
        MaintenanceStatus.COMPLETED,
        MaintenanceStatus.CANCELLED,
      ] as const;

      for (const current of terminalStatuses) {
        for (const requested of requestedTargets) {
          expect(() =>
            resolveAndValidateMaintenanceStatus(current, requested),
          ).toThrow(ConflictException);
        }
      }
    });
  });

  describe('validateScheduledAtEdit', () => {
    const currentDate = new Date('2026-12-01T10:00:00.000Z');
    const sameInstant = new Date('2026-12-01T10:00:00.000Z');
    const differentDate = new Date('2026-12-10T10:00:00.000Z');

    it('permite modificar scheduledAt cuando el estado resultante es SCHEDULED', () => {
      expect(() =>
        validateScheduledAtEdit({
          currentScheduledAt: currentDate,
          nextScheduledAt: differentDate,
          targetStatus: MaintenanceStatus.SCHEDULED,
        }),
      ).not.toThrow();
    });

    it('permite omitir scheduledAt o enviar exactamente el mismo instante UTC en cualquier estado no terminal', () => {
      for (const targetStatus of [
        MaintenanceStatus.IN_PROGRESS,
        MaintenanceStatus.COMPLETED,
        MaintenanceStatus.CANCELLED,
      ]) {
        expect(() =>
          validateScheduledAtEdit({
            currentScheduledAt: currentDate,
            nextScheduledAt: undefined,
            targetStatus,
          }),
        ).not.toThrow();

        expect(() =>
          validateScheduledAtEdit({
            currentScheduledAt: currentDate,
            nextScheduledAt: sameInstant,
            targetStatus,
          }),
        ).not.toThrow();
      }
    });

    it('rechaza con 409 Conflict modificar scheduledAt cuando el estado resultante no es SCHEDULED', () => {
      for (const targetStatus of [
        MaintenanceStatus.IN_PROGRESS,
        MaintenanceStatus.COMPLETED,
        MaintenanceStatus.CANCELLED,
      ]) {
        expect(() =>
          validateScheduledAtEdit({
            currentScheduledAt: currentDate,
            nextScheduledAt: differentDate,
            targetStatus,
          }),
        ).toThrow(ConflictException);
      }
    });
  });

  describe('validateMaintenanceNotesForTargetStatus', () => {
    it('acepta completionNotes no nulo solo con COMPLETED y cancellationReason no nulo solo con CANCELLED', () => {
      expect(() =>
        validateMaintenanceNotesForTargetStatus({
          targetStatus: MaintenanceStatus.COMPLETED,
          completionNotes: 'Reemplazo de pasta térmica completado',
          cancellationReason: null,
        }),
      ).not.toThrow();

      expect(() =>
        validateMaintenanceNotesForTargetStatus({
          targetStatus: MaintenanceStatus.CANCELLED,
          completionNotes: null,
          cancellationReason: 'Cliente solicitó reprogramación indefinida',
        }),
      ).not.toThrow();

      expect(() =>
        validateMaintenanceNotesForTargetStatus({
          targetStatus: MaintenanceStatus.SCHEDULED,
          completionNotes: null,
          cancellationReason: null,
        }),
      ).not.toThrow();
    });

    it('rechaza con 400 BadRequest completionNotes o cancellationReason incompatibles con el estado resultante', () => {
      for (const nonCompleted of [
        MaintenanceStatus.SCHEDULED,
        MaintenanceStatus.IN_PROGRESS,
        MaintenanceStatus.CANCELLED,
      ]) {
        expect(() =>
          validateMaintenanceNotesForTargetStatus({
            targetStatus: nonCompleted,
            completionNotes: 'Nota inválida',
          }),
        ).toThrow(BadRequestException);
      }

      for (const nonCancelled of [
        MaintenanceStatus.SCHEDULED,
        MaintenanceStatus.IN_PROGRESS,
        MaintenanceStatus.COMPLETED,
      ]) {
        expect(() =>
          validateMaintenanceNotesForTargetStatus({
            targetStatus: nonCancelled,
            cancellationReason: 'Motivo inválido',
          }),
        ).toThrow(BadRequestException);
      }
    });
  });

  describe('resolveMaintenanceStatusTimestamps', () => {
    const t0 = new Date('2026-11-20T09:00:00.000Z');
    const t1 = new Date('2026-11-25T15:30:00.000Z');

    it('preserva timestamps cuando el estado no cambia', () => {
      expect(
        resolveMaintenanceStatusTimestamps({
          currentStatus: MaintenanceStatus.IN_PROGRESS,
          targetStatus: MaintenanceStatus.IN_PROGRESS,
          currentStartedAt: t0,
          currentCompletedAt: null,
          currentCancelledAt: null,
          now: t1,
        }),
      ).toEqual({
        startedAt: t0,
        completedAt: null,
        cancelledAt: null,
      });
    });

    it('fija y limpia timestamps correctamente en cada transición', () => {
      // SCHEDULED -> IN_PROGRESS
      expect(
        resolveMaintenanceStatusTimestamps({
          currentStatus: MaintenanceStatus.SCHEDULED,
          targetStatus: MaintenanceStatus.IN_PROGRESS,
          currentStartedAt: null,
          currentCompletedAt: null,
          currentCancelledAt: null,
          now: t1,
        }),
      ).toEqual({
        startedAt: t1,
        completedAt: null,
        cancelledAt: null,
      });

      // IN_PROGRESS -> SCHEDULED limpia startedAt
      expect(
        resolveMaintenanceStatusTimestamps({
          currentStatus: MaintenanceStatus.IN_PROGRESS,
          targetStatus: MaintenanceStatus.SCHEDULED,
          currentStartedAt: t0,
          currentCompletedAt: null,
          currentCancelledAt: null,
          now: t1,
        }),
      ).toEqual({
        startedAt: null,
        completedAt: null,
        cancelledAt: null,
      });

      // IN_PROGRESS -> COMPLETED conserva startedAt y fija completedAt
      expect(
        resolveMaintenanceStatusTimestamps({
          currentStatus: MaintenanceStatus.IN_PROGRESS,
          targetStatus: MaintenanceStatus.COMPLETED,
          currentStartedAt: t0,
          currentCompletedAt: null,
          currentCancelledAt: null,
          now: t1,
        }),
      ).toEqual({
        startedAt: t0,
        completedAt: t1,
        cancelledAt: null,
      });

      // IN_PROGRESS -> CANCELLED conserva startedAt y fija cancelledAt
      expect(
        resolveMaintenanceStatusTimestamps({
          currentStatus: MaintenanceStatus.IN_PROGRESS,
          targetStatus: MaintenanceStatus.CANCELLED,
          currentStartedAt: t0,
          currentCompletedAt: null,
          currentCancelledAt: null,
          now: t1,
        }),
      ).toEqual({
        startedAt: t0,
        completedAt: null,
        cancelledAt: t1,
      });
    });
  });

  describe('computeNextScheduledAt', () => {
    it('devuelve null para NONE y suma +7 días UTC exactos para WEEKLY', () => {
      const base = new Date('2026-12-28T14:30:15.250Z');
      expect(
        computeNextScheduledAt(base, MaintenanceFrequency.NONE),
      ).toBeNull();
      expect(
        computeNextScheduledAt(
          base,
          MaintenanceFrequency.WEEKLY,
        )?.toISOString(),
      ).toBe('2027-01-04T14:30:15.250Z');
    });

    it('aplica clamping determinístico en UTC para MONTHLY en días 31 y febrero (bisiesto y no bisiesto)', () => {
      expect(
        computeNextScheduledAt(
          new Date('2026-01-31T23:59:59.999Z'),
          MaintenanceFrequency.MONTHLY,
        )?.toISOString(),
      ).toBe('2026-02-28T23:59:59.999Z');

      // Año bisiesto 2028
      expect(
        computeNextScheduledAt(
          new Date('2028-01-31T08:15:00.000Z'),
          MaintenanceFrequency.MONTHLY,
        )?.toISOString(),
      ).toBe('2028-02-29T08:15:00.000Z');

      // Cruce de año diciembre -> enero
      expect(
        computeNextScheduledAt(
          new Date('2026-12-31T12:00:00.000Z'),
          MaintenanceFrequency.MONTHLY,
        )?.toISOString(),
      ).toBe('2027-01-31T12:00:00.000Z');
    });

    it('aplica clamping determinístico en UTC para QUARTERLY y YEARLY (incluyendo 29 feb -> 28 feb)', () => {
      expect(
        computeNextScheduledAt(
          new Date('2026-11-30T10:00:00.000Z'),
          MaintenanceFrequency.QUARTERLY,
        )?.toISOString(),
      ).toBe('2027-02-28T10:00:00.000Z');

      expect(
        computeNextScheduledAt(
          new Date('2028-11-30T10:00:00.000Z'),
          MaintenanceFrequency.QUARTERLY,
        )?.toISOString(),
      ).toBe('2029-02-28T10:00:00.000Z');

      expect(
        computeNextScheduledAt(
          new Date('2026-05-31T10:00:00.000Z'),
          MaintenanceFrequency.QUARTERLY,
        )?.toISOString(),
      ).toBe('2026-08-31T10:00:00.000Z');

      expect(
        computeNextScheduledAt(
          new Date('2028-02-29T16:45:00.000Z'),
          MaintenanceFrequency.YEARLY,
        )?.toISOString(),
      ).toBe('2029-02-28T16:45:00.000Z');
    });
  });

  describe('isMaintenanceTaskOverdue', () => {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const past = new Date('2026-11-29T11:59:59.999Z');
    const equal = new Date('2026-11-29T12:00:00.000Z');
    const future = new Date('2026-11-29T12:00:00.001Z');

    it('es true únicamente cuando status es SCHEDULED o IN_PROGRESS y scheduledAt < now', () => {
      expect(
        isMaintenanceTaskOverdue(MaintenanceStatus.SCHEDULED, past, now),
      ).toBe(true);
      expect(
        isMaintenanceTaskOverdue(MaintenanceStatus.IN_PROGRESS, past, now),
      ).toBe(true);

      expect(
        isMaintenanceTaskOverdue(MaintenanceStatus.SCHEDULED, equal, now),
      ).toBe(false);
      expect(
        isMaintenanceTaskOverdue(MaintenanceStatus.SCHEDULED, future, now),
      ).toBe(false);
      expect(
        isMaintenanceTaskOverdue(MaintenanceStatus.COMPLETED, past, now),
      ).toBe(false);
      expect(
        isMaintenanceTaskOverdue(MaintenanceStatus.CANCELLED, past, now),
      ).toBe(false);
    });
  });

  describe('computeMaintenanceUpdateDiff', () => {
    const techA = '11111111-1111-4111-8111-111111111111';
    const techB = '22222222-2222-4222-8222-222222222222';
    const assetA = '33333333-3333-4333-8333-333333333333';
    const assetB = '44444444-4444-4444-8444-444444444444';

    const baseSnapshot: MaintenanceUpdateSnapshot = {
      title: 'Limpieza preventiva UPS',
      description: 'Inspección de baterías y carga',
      priority: MaintenancePriority.MEDIUM,
      frequency: MaintenanceFrequency.MONTHLY,
      status: MaintenanceStatus.SCHEDULED,
      scheduledAt: new Date('2026-12-01T10:00:00.000Z'),
      assignedToId: techA,
      assetId: assetA,
      completionNotes: null,
      cancellationReason: null,
    };

    it('detecta no-op cuando ningún campo ni instante UTC ni estado ni asignación cambia', () => {
      expect(
        computeMaintenanceUpdateDiff(baseSnapshot, {
          ...baseSnapshot,
          scheduledAt: new Date('2026-12-01T10:00:00.000Z'),
        }),
      ).toEqual({
        isNoOp: true,
        changedFields: [],
        statusChanged: false,
        transitionedToCompleted: false,
        shouldRecur: false,
        assigned: false,
        unassigned: false,
      });
    });

    it('calcula changedFields, transición a COMPLETED con recurrencia y asignación/desasignación', () => {
      expect(
        computeMaintenanceUpdateDiff(baseSnapshot, {
          ...baseSnapshot,
          title: 'Limpieza preventiva UPS Principal',
          priority: MaintenancePriority.HIGH,
          assetId: assetB,
          status: MaintenanceStatus.COMPLETED,
          completionNotes: 'Baterías OK',
          assignedToId: techB,
        }),
      ).toEqual({
        isNoOp: false,
        changedFields: ['title', 'priority', 'assetId', 'completionNotes'],
        statusChanged: true,
        transitionedToCompleted: true,
        shouldRecur: true,
        assigned: true,
        unassigned: false,
      });

      expect(
        computeMaintenanceUpdateDiff(
          { ...baseSnapshot, frequency: MaintenanceFrequency.NONE },
          {
            ...baseSnapshot,
            frequency: MaintenanceFrequency.NONE,
            status: MaintenanceStatus.COMPLETED,
          },
        ),
      ).toEqual({
        isNoOp: false,
        changedFields: [],
        statusChanged: true,
        transitionedToCompleted: true,
        shouldRecur: false,
        assigned: false,
        unassigned: false,
      });

      expect(
        computeMaintenanceUpdateDiff(baseSnapshot, {
          ...baseSnapshot,
          assignedToId: null,
        }),
      ).toEqual({
        isNoOp: false,
        changedFields: [],
        statusChanged: false,
        transitionedToCompleted: false,
        shouldRecur: false,
        assigned: false,
        unassigned: true,
      });
    });
  });
});
