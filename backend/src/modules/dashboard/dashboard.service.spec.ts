import {
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../common/types/auth-context.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { DashboardScopeService } from './dashboard-scope.service.js';
import { DashboardService } from './dashboard.service.js';

describe('DashboardService (transactional & sequential guarantees)', () => {
  const mspId = '11111111-1111-4111-8111-111111111111';
  const clientAId = '22222222-2222-4222-8222-222222222222';
  const otherMspId = '44444444-4444-4444-8444-444444444444';
  const otherClientId = '55555555-5555-4555-8555-555555555555';
  const userId = '66666666-6666-4666-8666-666666666666';

  const mspAdminAuth: AuthContext = {
    userId,
    sessionId: 'sess-1',
    familyId: 'fam-1',
    orgId: mspId,
    mspId,
    role: Role.MSP_ADMIN,
    platformRole: null,
    sessionVersion: 0,
  };

  const clientUserAuth: AuthContext = {
    userId,
    sessionId: 'sess-2',
    familyId: 'fam-2',
    orgId: clientAId,
    mspId,
    role: Role.CLIENT_USER,
    platformRole: null,
    sessionVersion: 0,
  };

  function createSequentialHarness(options?: {
    orgLookupResult?: Organization | null;
    queryHandler?: (
      sql: string,
      params: unknown[] | undefined,
      callIndex: number,
    ) => Promise<unknown[]>;
  }) {
    const timeline: string[] = [];
    const executedSql: Array<{ sql: string; params: unknown[] | undefined }> =
      [];
    let inFlight = 0;
    let maxConcurrent = 0;
    let queryCallIndex = 0;

    const auditRecordMock = vi.fn().mockImplementation(async () => {
      timeline.push('audit_record');
    });
    const auditService = {
      record: auditRecordMock,
    } as unknown as AuditService;
    const scopeService = new DashboardScopeService(auditService);

    const orgFindOneMock = vi.fn().mockImplementation(async () => {
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      timeline.push('org_lookup');
      await Promise.resolve();
      inFlight -= 1;
      return options?.orgLookupResult ?? null;
    });

    const managerQueryMock = vi
      .fn()
      .mockImplementation(async (sql: string, params?: unknown[]) => {
        inFlight += 1;
        maxConcurrent = Math.max(maxConcurrent, inFlight);
        const currentCall = queryCallIndex;
        queryCallIndex += 1;

        const trimmed = sql.trim();
        if (trimmed === 'SET TRANSACTION READ ONLY') {
          timeline.push('set_read_only');
        } else if (trimmed.includes('FROM organizations o')) {
          timeline.push('query_organizations');
        } else if (trimmed.includes('FROM assets a')) {
          timeline.push('query_assets');
        } else if (trimmed.includes('FROM tickets t')) {
          timeline.push('query_tickets');
        } else if (trimmed.includes('FROM maintenance_tasks m')) {
          timeline.push('query_maintenance');
        }

        executedSql.push({ sql: trimmed, params });
        await Promise.resolve();

        try {
          if (options?.queryHandler) {
            return await options.queryHandler(trimmed, params, currentCall);
          }

          if (trimmed === 'SET TRANSACTION READ ONLY') {
            return [];
          }
          return [{}];
        } finally {
          inFlight -= 1;
        }
      });

    const manager = {
      query: managerQueryMock,
      getRepository: vi.fn().mockReturnValue({
        findOne: orgFindOneMock,
      }),
    } as unknown as EntityManager;

    const transactionMock = vi
      .fn()
      .mockImplementation(
        async (
          isolationLevel: string,
          cb: (em: EntityManager) => Promise<unknown>,
        ) => {
          timeline.push(`tx_start:${isolationLevel}`);
          try {
            return await cb(manager);
          } finally {
            timeline.push('tx_end');
          }
        },
      );

    const dataSource = {
      transaction: transactionMock,
    } as unknown as DataSource;

    const service = new DashboardService(dataSource, scopeService);

    return {
      service,
      transactionMock,
      managerQueryMock,
      orgFindOneMock,
      auditRecordMock,
      timeline,
      executedSql,
      getMaxConcurrent: () => maxConcurrent,
    };
  }

  it('abre REPEATABLE READ, ejecuta SET TRANSACTION READ ONLY primero y corre las consultas secuencialmente con await', async () => {
    const harness = createSequentialHarness({
      queryHandler: async (sql) => {
        if (sql === 'SET TRANSACTION READ ONLY') {
          return [];
        }
        if (sql.includes('FROM organizations o')) {
          return [{ total: '2', active: '1', suspended: '1' }];
        }
        if (sql.includes('FROM assets a')) {
          return [{ total: '4', unassigned: '1', status_active: '4' }];
        }
        if (sql.includes('FROM tickets t')) {
          return [
            {
              total: '3',
              open: '2',
              unassigned: '1',
              status_open: '2',
              status_closed: '1',
              priority_high: '2',
            },
          ];
        }
        if (sql.includes('FROM maintenance_tasks m')) {
          return [
            {
              total: '1',
              overdue: '0',
              upcoming_7d: '1',
              unassigned: '1',
              status_scheduled: '1',
              priority_medium: '1',
            },
          ];
        }
        return [{}];
      },
    });

    const result = await harness.service.getSummary(mspAdminAuth, {});

    expect(harness.transactionMock).toHaveBeenCalledTimes(1);
    expect(harness.transactionMock).toHaveBeenCalledWith(
      'REPEATABLE READ',
      expect.any(Function),
    );
    expect(harness.getMaxConcurrent()).toBe(1);
    expect(harness.timeline).toEqual([
      'tx_start:REPEATABLE READ',
      'set_read_only',
      'query_organizations',
      'query_assets',
      'query_tickets',
      'query_maintenance',
      'tx_end',
    ]);
    expect(harness.auditRecordMock).not.toHaveBeenCalled();

    // Verifica que maintenance usa el mismo instante UTC que generatedAt y upcomingEnd = now + 7 días
    const maintenanceCall = harness.executedSql.find((q) =>
      q.sql.includes('FROM maintenance_tasks m'),
    );
    expect(maintenanceCall?.params).toBeDefined();
    const nowParam = maintenanceCall?.params?.[1] as Date;
    const upcomingEndParam = maintenanceCall?.params?.[2] as Date;
    expect(nowParam).toBeInstanceOf(Date);
    expect(upcomingEndParam).toBeInstanceOf(Date);
    expect(nowParam.toISOString()).toBe(result.generatedAt);
    expect(upcomingEndParam.getTime() - nowParam.getTime()).toBe(
      7 * 24 * 60 * 60 * 1000,
    );

    expect(result.scope).toBe('MSP');
    expect(result.organizationId).toBeNull();
    expect(result.organizations).toEqual({ total: 2, active: 1, suspended: 1 });
    expect(result.assets.total).toBe(4);
    expect(result.tickets.total).toBe(3);
    expect(result.maintenance.total).toBe(1);
  });

  it('en sesión MSP con ?organizationId valida Organization dentro de la tx READ ONLY y no consulta organizations agregado', async () => {
    const harness = createSequentialHarness({
      orgLookupResult: {
        id: clientAId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId,
        deletedAt: null,
      } as Organization,
    });

    const result = await harness.service.getSummary(mspAdminAuth, {
      organizationId: clientAId,
    });

    expect(harness.getMaxConcurrent()).toBe(1);
    expect(harness.timeline).toEqual([
      'tx_start:REPEATABLE READ',
      'set_read_only',
      'org_lookup',
      'query_assets',
      'query_tickets',
      'query_maintenance',
      'tx_end',
    ]);
    expect(result.scope).toBe('CLIENT');
    expect(result.organizationId).toBe(clientAId);
    expect(result.organizations).toBeNull();
  });

  it('en sesión MSP con ?organizationId fuera de ámbito cierra la tx READ ONLY y recién después registra auth.cross_tenant_denied', async () => {
    const harness = createSequentialHarness({
      orgLookupResult: {
        id: otherClientId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId: otherMspId,
        deletedAt: null,
      } as Organization,
    });

    await expect(
      harness.service.getSummary(
        mspAdminAuth,
        { organizationId: otherClientId },
        { method: 'GET', ipAddress: '10.0.0.1' },
      ),
    ).rejects.toThrow(NotFoundException);

    expect(harness.timeline).toEqual([
      'tx_start:REPEATABLE READ',
      'set_read_only',
      'org_lookup',
      'tx_end',
      'audit_record',
    ]);
    expect(harness.auditRecordMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'auth.cross_tenant_denied',
        entityType: 'Organization',
        entityId: otherClientId,
        organizationId: mspId,
      }),
    );
  });

  it('en sesión MSP con ?organizationId inexistente responde 404 sin registrar auth.cross_tenant_denied', async () => {
    const harness = createSequentialHarness({
      orgLookupResult: null,
    });

    await expect(
      harness.service.getSummary(mspAdminAuth, { organizationId: clientAId }),
    ).rejects.toThrow(NotFoundException);

    expect(harness.timeline).toEqual([
      'tx_start:REPEATABLE READ',
      'set_read_only',
      'org_lookup',
      'tx_end',
    ]);
    expect(harness.auditRecordMock).not.toHaveBeenCalled();
  });

  it('para CLIENT_USER incluye filtro t.requester_id en la consulta de tickets', async () => {
    const harness = createSequentialHarness();

    const result = await harness.service.getSummary(clientUserAuth, {});

    expect(result.scope).toBe('CLIENT');
    expect(result.organizationId).toBe(clientAId);

    const ticketsQuery = harness.executedSql.find((q) =>
      q.sql.includes('FROM tickets t'),
    );
    expect(ticketsQuery?.sql).toContain('t.requester_id = $3');
    expect(ticketsQuery?.params).toEqual([mspId, clientAId, userId]);
  });

  it('propaga errores de consulta SQL o de normalización sin devolver un dashboard parcial', async () => {
    const failingQueryHarness = createSequentialHarness({
      queryHandler: async (sql) => {
        if (sql.includes('FROM tickets t')) {
          throw new Error('pg timeout');
        }
        return [{}];
      },
    });

    await expect(
      failingQueryHarness.service.getSummary(mspAdminAuth, {}),
    ).rejects.toThrow('pg timeout');
    expect(failingQueryHarness.timeline).toEqual([
      'tx_start:REPEATABLE READ',
      'set_read_only',
      'query_organizations',
      'query_assets',
      'query_tickets',
      'tx_end',
    ]);

    const failingNormalizationHarness = createSequentialHarness({
      queryHandler: async (sql) => {
        if (sql.includes('FROM assets a')) {
          return [{ total: '-1' }];
        }
        return [{}];
      },
    });

    await expect(
      failingNormalizationHarness.service.getSummary(mspAdminAuth, {}),
    ).rejects.toThrow(InternalServerErrorException);
  });
});
