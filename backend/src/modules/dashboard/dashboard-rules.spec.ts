import { InternalServerErrorException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  AssetCategory,
  AssetStatus,
  MaintenancePriority,
  MaintenanceStatus,
  TicketPriority,
  TicketStatus,
} from '../../database/entities/enums.js';
import {
  computeUpcomingWindowEnd,
  mapAssetsSummary,
  mapMaintenanceSummary,
  mapOrganizationsSummary,
  mapTicketsSummary,
  toNonNegativeInt,
} from './dashboard-rules.js';
import {
  DashboardAssetsByCategoryDto,
  DashboardAssetsByStatusDto,
  DashboardAssetsSummaryDto,
  DashboardMaintenanceByPriorityDto,
  DashboardMaintenanceByStatusDto,
  DashboardMaintenanceSummaryDto,
  DashboardOrganizationsSummaryDto,
  DashboardTicketsByPriorityDto,
  DashboardTicketsByStatusDto,
  DashboardTicketsSummaryDto,
} from './dto/dashboard-response.dto.js';

describe('dashboard-rules', () => {
  describe('computeUpcomingWindowEnd', () => {
    it('calcula exactamente now + 7 días en UTC sin mutar el Date original', () => {
      const now = new Date('2026-11-29T12:34:56.789Z');
      const originalTime = now.getTime();

      const upcomingEnd = computeUpcomingWindowEnd(now);

      expect(now.getTime()).toBe(originalTime);
      expect(upcomingEnd.toISOString()).toBe('2026-12-06T12:34:56.789Z');
      expect(upcomingEnd.getTime() - now.getTime()).toBe(
        7 * 24 * 60 * 60 * 1000,
      );
    });
  });

  describe('toNonNegativeInt', () => {
    it('acepta enteros no negativos y strings numéricos seguros de PostgreSQL', () => {
      expect(toNonNegativeInt(0)).toBe(0);
      expect(toNonNegativeInt(-0)).toBe(0);
      expect(toNonNegativeInt(42)).toBe(42);
      expect(toNonNegativeInt(Number.MAX_SAFE_INTEGER)).toBe(
        Number.MAX_SAFE_INTEGER,
      );

      expect(toNonNegativeInt('0')).toBe(0);
      expect(toNonNegativeInt('42')).toBe(42);
      expect(toNonNegativeInt(String(Number.MAX_SAFE_INTEGER))).toBe(
        Number.MAX_SAFE_INTEGER,
      );
    });

    it('rechaza negativos, decimales, strings inválidos, tipos no válidos y valores fuera de rango seguro', () => {
      const invalidInputs: unknown[] = [
        -1,
        '-1',
        1.5,
        '1.5',
        '1e3',
        '+4',
        ' 4',
        '4 ',
        'abc',
        '',
        '   ',
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        Number.MAX_SAFE_INTEGER + 1,
        '9007199254740992',
        null,
        undefined,
        true,
        {},
        [],
      ];

      for (const value of invalidInputs) {
        expect(() => toNonNegativeInt(value)).toThrow(
          InternalServerErrorException,
        );
      }
    });
  });

  describe('mappers de agregaciones', () => {
    it('inicializa todos los contadores y claves de enums en 0 ante resultados vacíos', () => {
      const orgs = mapOrganizationsSummary(undefined);
      expect(orgs).toBeInstanceOf(DashboardOrganizationsSummaryDto);
      expect(orgs).toEqual({ total: 0, active: 0, suspended: 0 });

      const assets = mapAssetsSummary(null);
      expect(assets).toBeInstanceOf(DashboardAssetsSummaryDto);
      expect(assets.byStatus).toBeInstanceOf(DashboardAssetsByStatusDto);
      expect(assets.byCategory).toBeInstanceOf(DashboardAssetsByCategoryDto);
      expect(assets).toEqual({
        total: 0,
        unassigned: 0,
        byStatus: {
          [AssetStatus.ACTIVE]: 0,
          [AssetStatus.IN_STOCK]: 0,
          [AssetStatus.IN_MAINTENANCE]: 0,
          [AssetStatus.RETIRED]: 0,
        },
        byCategory: {
          [AssetCategory.WORKSTATION]: 0,
          [AssetCategory.LAPTOP]: 0,
          [AssetCategory.SERVER]: 0,
          [AssetCategory.NETWORK]: 0,
          [AssetCategory.PRINTER]: 0,
          [AssetCategory.PERIPHERAL]: 0,
          [AssetCategory.MOBILE]: 0,
          [AssetCategory.OTHER]: 0,
        },
      });

      const tickets = mapTicketsSummary({});
      expect(tickets).toBeInstanceOf(DashboardTicketsSummaryDto);
      expect(tickets.byStatus).toBeInstanceOf(DashboardTicketsByStatusDto);
      expect(tickets.byPriority).toBeInstanceOf(DashboardTicketsByPriorityDto);
      expect(tickets).toEqual({
        total: 0,
        open: 0,
        unassigned: 0,
        byStatus: {
          [TicketStatus.OPEN]: 0,
          [TicketStatus.IN_PROGRESS]: 0,
          [TicketStatus.WAITING_CLIENT]: 0,
          [TicketStatus.RESOLVED]: 0,
          [TicketStatus.CLOSED]: 0,
        },
        byPriority: {
          [TicketPriority.LOW]: 0,
          [TicketPriority.MEDIUM]: 0,
          [TicketPriority.HIGH]: 0,
          [TicketPriority.URGENT]: 0,
        },
      });

      const maintenance = mapMaintenanceSummary(undefined);
      expect(maintenance).toBeInstanceOf(DashboardMaintenanceSummaryDto);
      expect(maintenance.byStatus).toBeInstanceOf(
        DashboardMaintenanceByStatusDto,
      );
      expect(maintenance.byPriority).toBeInstanceOf(
        DashboardMaintenanceByPriorityDto,
      );
      expect(maintenance).toEqual({
        total: 0,
        overdue: 0,
        upcoming7d: 0,
        unassigned: 0,
        byStatus: {
          [MaintenanceStatus.SCHEDULED]: 0,
          [MaintenanceStatus.IN_PROGRESS]: 0,
          [MaintenanceStatus.COMPLETED]: 0,
          [MaintenanceStatus.CANCELLED]: 0,
        },
        byPriority: {
          [MaintenancePriority.LOW]: 0,
          [MaintenancePriority.MEDIUM]: 0,
          [MaintenancePriority.HIGH]: 0,
          [MaintenancePriority.URGENT]: 0,
        },
      });
    });

    it('mapea filas crudas con strings bigint de PostgreSQL a enteros seguros', () => {
      expect(
        mapOrganizationsSummary({ total: '5', active: '4', suspended: '1' }),
      ).toEqual({
        total: 5,
        active: 4,
        suspended: 1,
      });

      expect(
        mapAssetsSummary({
          total: '10',
          unassigned: '3',
          status_active: '5',
          status_in_stock: '2',
          status_in_maintenance: '1',
          status_retired: '2',
          category_workstation: '2',
          category_laptop: '3',
          category_server: '1',
          category_network: '1',
          category_printer: '1',
          category_peripheral: '1',
          category_mobile: '1',
          category_other: '0',
        }),
      ).toEqual({
        total: 10,
        unassigned: 3,
        byStatus: {
          ACTIVE: 5,
          IN_STOCK: 2,
          IN_MAINTENANCE: 1,
          RETIRED: 2,
        },
        byCategory: {
          WORKSTATION: 2,
          LAPTOP: 3,
          SERVER: 1,
          NETWORK: 1,
          PRINTER: 1,
          PERIPHERAL: 1,
          MOBILE: 1,
          OTHER: 0,
        },
      });

      expect(
        mapTicketsSummary({
          total: '9',
          open: '6',
          unassigned: '2',
          status_open: '2',
          status_in_progress: '3',
          status_waiting_client: '1',
          status_resolved: '2',
          status_closed: '1',
          priority_low: '1',
          priority_medium: '2',
          priority_high: '2',
          priority_urgent: '1',
        }),
      ).toEqual({
        total: 9,
        open: 6,
        unassigned: 2,
        byStatus: {
          OPEN: 2,
          IN_PROGRESS: 3,
          WAITING_CLIENT: 1,
          RESOLVED: 2,
          CLOSED: 1,
        },
        byPriority: {
          LOW: 1,
          MEDIUM: 2,
          HIGH: 2,
          URGENT: 1,
        },
      });

      expect(
        mapMaintenanceSummary({
          total: '7',
          overdue: '1',
          upcoming_7d: '2',
          unassigned: '1',
          status_scheduled: '3',
          status_in_progress: '1',
          status_completed: '2',
          status_cancelled: '1',
          priority_low: '1',
          priority_medium: '1',
          priority_high: '1',
          priority_urgent: '1',
        }),
      ).toEqual({
        total: 7,
        overdue: 1,
        upcoming7d: 2,
        unassigned: 1,
        byStatus: {
          SCHEDULED: 3,
          IN_PROGRESS: 1,
          COMPLETED: 2,
          CANCELLED: 1,
        },
        byPriority: {
          LOW: 1,
          MEDIUM: 1,
          HIGH: 1,
          URGENT: 1,
        },
      });
    });

    it('propaga InternalServerErrorException si una columna cruda es inválida', () => {
      expect(() => mapTicketsSummary({ total: '-1', open: '0' })).toThrow(
        InternalServerErrorException,
      );
      expect(() =>
        mapAssetsSummary({ total: '1', unassigned: 'not-a-number' }),
      ).toThrow(InternalServerErrorException);
    });
  });
});
