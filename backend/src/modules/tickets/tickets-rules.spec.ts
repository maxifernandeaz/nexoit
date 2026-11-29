import { ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  Role,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../../database/entities/enums.js';
import {
  type TicketUpdateSnapshot,
  computeTicketUpdateDiff,
  formatTicketCode,
  normalizeRequiredText,
  normalizeSearchTerm,
  resolveTicketStatusTimestamps,
  validateTicketPatchPermissionsAndTransition,
} from './tickets-rules.js';

describe('tickets-rules', () => {
  describe('formateo y normalización', () => {
    it('formatTicketCode formatea ticketNumber con 4 dígitos mínimo', () => {
      expect(formatTicketCode(1)).toBe('TKT-0001');
      expect(formatTicketCode(42)).toBe('TKT-0042');
      expect(formatTicketCode(9999)).toBe('TKT-9999');
      expect(formatTicketCode(10000)).toBe('TKT-10000');
    });

    it('normalizeRequiredText y normalizeSearchTerm aplican trim y colapsan búsqueda vacía a undefined', () => {
      expect(normalizeRequiredText('  Falla de VPN  ')).toBe('Falla de VPN');
      expect(normalizeSearchTerm(undefined)).toBeUndefined();
      expect(normalizeSearchTerm('')).toBeUndefined();
      expect(normalizeSearchTerm('   \t ')).toBeUndefined();
      expect(normalizeSearchTerm('  TKT-0001  ')).toBe('TKT-0001');
    });
  });

  describe('validateTicketPatchPermissionsAndTransition', () => {
    const baseInput = {
      hasTitle: false,
      hasDescription: false,
      hasPriority: false,
      hasCategory: false,
      hasAssignedToId: false,
      hasAssetId: false,
    };

    it('bloquea con 409 cualquier PATCH sobre un ticket en estado CLOSED para todos los roles', () => {
      for (const actorRole of [
        Role.MSP_ADMIN,
        Role.MSP_TECHNICIAN,
        Role.CLIENT_ADMIN,
        Role.CLIENT_USER,
      ]) {
        expect(() =>
          validateTicketPatchPermissionsAndTransition({
            ...baseInput,
            actorRole,
            currentStatus: TicketStatus.CLOSED,
            nextStatus: TicketStatus.OPEN,
          }),
        ).toThrow(ConflictException);

        expect(() =>
          validateTicketPatchPermissionsAndTransition({
            ...baseInput,
            actorRole,
            currentStatus: TicketStatus.CLOSED,
            hasTitle: true,
          }),
        ).toThrow(ConflictException);
      }
    });

    it('permite la matriz completa de transiciones desde estados no terminales para MSP_ADMIN y MSP_TECHNICIAN', () => {
      const nonClosedStatuses = [
        TicketStatus.OPEN,
        TicketStatus.IN_PROGRESS,
        TicketStatus.WAITING_CLIENT,
        TicketStatus.RESOLVED,
      ] as const;
      const allTargets = [
        TicketStatus.OPEN,
        TicketStatus.IN_PROGRESS,
        TicketStatus.WAITING_CLIENT,
        TicketStatus.RESOLVED,
        TicketStatus.CLOSED,
      ] as const;

      for (const actorRole of [Role.MSP_ADMIN, Role.MSP_TECHNICIAN]) {
        for (const currentStatus of nonClosedStatuses) {
          expect(() =>
            validateTicketPatchPermissionsAndTransition({
              ...baseInput,
              actorRole,
              currentStatus,
              hasTitle: true,
              hasDescription: true,
              hasPriority: true,
              hasCategory: true,
              hasAssignedToId: true,
              hasAssetId: true,
              nextStatus: undefined,
            }),
          ).not.toThrow();

          for (const nextStatus of allTargets) {
            expect(() =>
              validateTicketPatchPermissionsAndTransition({
                ...baseInput,
                actorRole,
                currentStatus,
                nextStatus,
              }),
            ).not.toThrow();
          }
        }
      }
    });

    it('permite a CLIENT_ADMIN y CLIENT_USER únicamente RESOLVED -> CLOSED | OPEN sin otros campos', () => {
      for (const actorRole of [Role.CLIENT_ADMIN, Role.CLIENT_USER]) {
        expect(() =>
          validateTicketPatchPermissionsAndTransition({
            ...baseInput,
            actorRole,
            currentStatus: TicketStatus.RESOLVED,
            nextStatus: TicketStatus.CLOSED,
          }),
        ).not.toThrow();

        expect(() =>
          validateTicketPatchPermissionsAndTransition({
            ...baseInput,
            actorRole,
            currentStatus: TicketStatus.RESOLVED,
            nextStatus: TicketStatus.OPEN,
          }),
        ).not.toThrow();

        expect(() =>
          validateTicketPatchPermissionsAndTransition({
            ...baseInput,
            actorRole,
            currentStatus: TicketStatus.RESOLVED,
            nextStatus: TicketStatus.RESOLVED,
          }),
        ).toThrow(ForbiddenException);

        for (const forbiddenTarget of [
          TicketStatus.IN_PROGRESS,
          TicketStatus.WAITING_CLIENT,
          TicketStatus.RESOLVED,
        ]) {
          expect(() =>
            validateTicketPatchPermissionsAndTransition({
              ...baseInput,
              actorRole,
              currentStatus: TicketStatus.RESOLVED,
              nextStatus: forbiddenTarget,
            }),
          ).toThrow(ForbiddenException);
        }

        for (const nonResolvedStatus of [
          TicketStatus.OPEN,
          TicketStatus.IN_PROGRESS,
          TicketStatus.WAITING_CLIENT,
        ]) {
          expect(() =>
            validateTicketPatchPermissionsAndTransition({
              ...baseInput,
              actorRole,
              currentStatus: nonResolvedStatus,
              nextStatus: TicketStatus.CLOSED,
            }),
          ).toThrow(ConflictException);

          expect(() =>
            validateTicketPatchPermissionsAndTransition({
              ...baseInput,
              actorRole,
              currentStatus: nonResolvedStatus,
              nextStatus: TicketStatus.OPEN,
            }),
          ).toThrow(ConflictException);
        }

        for (const fieldFlag of [
          'hasTitle',
          'hasDescription',
          'hasPriority',
          'hasCategory',
          'hasAssignedToId',
          'hasAssetId',
        ] as const) {
          expect(() =>
            validateTicketPatchPermissionsAndTransition({
              ...baseInput,
              actorRole,
              currentStatus: TicketStatus.RESOLVED,
              [fieldFlag]: true,
              nextStatus: TicketStatus.CLOSED,
            }),
          ).toThrow(ForbiddenException);
        }
      }
    });

    it('rechaza con 403 roles ajenos al tenant operativo', () => {
      expect(() =>
        validateTicketPatchPermissionsAndTransition({
          ...baseInput,
          actorRole: Role.PLATFORM_ADMIN,
          currentStatus: TicketStatus.OPEN,
          nextStatus: TicketStatus.IN_PROGRESS,
        }),
      ).toThrow(ForbiddenException);
    });
  });

  describe('resolveTicketStatusTimestamps', () => {
    const fixedNow = new Date('2026-11-28T12:00:00.000Z');
    const previousResolvedAt = new Date('2026-11-27T10:00:00.000Z');

    it('preserva timestamps si el estado no cambia', () => {
      expect(
        resolveTicketStatusTimestamps({
          currentStatus: TicketStatus.RESOLVED,
          nextStatus: TicketStatus.RESOLVED,
          currentResolvedAt: previousResolvedAt,
          currentClosedAt: null,
          now: fixedNow,
        }),
      ).toEqual({
        resolvedAt: previousResolvedAt,
        closedAt: null,
      });
    });

    it('fija resolvedAt al pasar a RESOLVED y lo limpia al reabrir desde RESOLVED', () => {
      expect(
        resolveTicketStatusTimestamps({
          currentStatus: TicketStatus.IN_PROGRESS,
          nextStatus: TicketStatus.RESOLVED,
          currentResolvedAt: null,
          currentClosedAt: null,
          now: fixedNow,
        }),
      ).toEqual({
        resolvedAt: fixedNow,
        closedAt: null,
      });

      for (const reopenTarget of [
        TicketStatus.OPEN,
        TicketStatus.IN_PROGRESS,
        TicketStatus.WAITING_CLIENT,
      ]) {
        expect(
          resolveTicketStatusTimestamps({
            currentStatus: TicketStatus.RESOLVED,
            nextStatus: reopenTarget,
            currentResolvedAt: previousResolvedAt,
            currentClosedAt: null,
            now: fixedNow,
          }),
        ).toEqual({
          resolvedAt: null,
          closedAt: null,
        });
      }
    });

    it('fija closedAt al pasar a CLOSED conservando resolvedAt si venía de RESOLVED o null si fue cierre directo', () => {
      expect(
        resolveTicketStatusTimestamps({
          currentStatus: TicketStatus.RESOLVED,
          nextStatus: TicketStatus.CLOSED,
          currentResolvedAt: previousResolvedAt,
          currentClosedAt: null,
          now: fixedNow,
        }),
      ).toEqual({
        resolvedAt: previousResolvedAt,
        closedAt: fixedNow,
      });

      expect(
        resolveTicketStatusTimestamps({
          currentStatus: TicketStatus.OPEN,
          nextStatus: TicketStatus.CLOSED,
          currentResolvedAt: null,
          currentClosedAt: null,
          now: fixedNow,
        }),
      ).toEqual({
        resolvedAt: null,
        closedAt: fixedNow,
      });
    });
  });

  describe('computeTicketUpdateDiff', () => {
    const techA = '11111111-1111-4111-8111-111111111111';
    const techB = '22222222-2222-4222-8222-222222222222';
    const assetA = '33333333-3333-4333-8333-333333333333';
    const assetB = '44444444-4444-4444-8444-444444444444';

    const baseSnapshot: TicketUpdateSnapshot = {
      title: 'Sin acceso a correo',
      description: 'El cliente reporta error 401 al autenticar',
      priority: TicketPriority.MEDIUM,
      category: TicketCategory.ACCESS,
      status: TicketStatus.OPEN,
      assignedToId: techA,
      assetId: assetA,
    };

    it('detecta no-op cuando todos los valores son iguales', () => {
      expect(
        computeTicketUpdateDiff(baseSnapshot, { ...baseSnapshot }),
      ).toEqual({
        isNoOp: true,
        changedFields: [],
        statusChanged: false,
        assigned: false,
        unassigned: false,
      });
    });

    it('calcula cambios generales, transición de estado y asignación/desasignación', () => {
      expect(
        computeTicketUpdateDiff(baseSnapshot, {
          ...baseSnapshot,
          title: 'Sin acceso a correo corporativo',
          priority: TicketPriority.HIGH,
          assetId: assetB,
          status: TicketStatus.IN_PROGRESS,
          assignedToId: techB,
        }),
      ).toEqual({
        isNoOp: false,
        changedFields: ['title', 'priority', 'assetId'],
        statusChanged: true,
        assigned: true,
        unassigned: false,
      });

      expect(
        computeTicketUpdateDiff(baseSnapshot, {
          ...baseSnapshot,
          assignedToId: null,
        }),
      ).toEqual({
        isNoOp: false,
        changedFields: [],
        statusChanged: false,
        assigned: false,
        unassigned: true,
      });

      expect(
        computeTicketUpdateDiff(
          { ...baseSnapshot, assignedToId: null },
          { ...baseSnapshot, assignedToId: techA },
        ),
      ).toEqual({
        isNoOp: false,
        changedFields: [],
        statusChanged: false,
        assigned: true,
        unassigned: false,
      });
    });
  });
});
