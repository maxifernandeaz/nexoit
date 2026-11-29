import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../common/types/auth-context.js';
import type { AuditLog } from '../../database/entities/audit-log.entity.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import type { Organization } from '../../database/entities/organization.entity.js';
import type { User } from '../../database/entities/user.entity.js';
import { AuditQueryService } from './audit-query.service.js';
import { AuditScopeService } from './audit-scope.service.js';
import { AuditService } from './audit.service.js';

function makeAuditLog(overrides?: Partial<AuditLog>): AuditLog {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    actorUserId: '66666666-6666-4666-8666-666666666666',
    organizationId: '22222222-2222-4222-8222-222222222222',
    action: 'user.deleted',
    entityType: 'User',
    entityId: '77777777-7777-4777-8777-777777777777',
    metadata: { email: 'user@client.test', emailHash: 'hash-1' },
    ipAddress: '198.51.100.5',
    userAgent: 'TestAgent/1.0',
    createdAt: new Date('2026-11-29T10:00:00.000Z'),
    actor: {
      id: '66666666-6666-4666-8666-666666666666',
      fullName: 'Actor Test',
      deletedAt: null,
    } as User,
    organization: {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Client A',
      slug: 'client-a',
      type: OrganizationType.CLIENT,
      status: OrganizationStatus.ACTIVE,
      mspId: '11111111-1111-4111-8111-111111111111',
      deletedAt: null,
    } as Organization,
    ...overrides,
  } as AuditLog;
}

describe('AuditQueryService (transactional & sequential guarantees)', () => {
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

  const clientAdminAuth: AuthContext = {
    userId,
    sessionId: 'sess-2',
    familyId: 'fam-2',
    orgId: clientAId,
    mspId,
    role: Role.CLIENT_ADMIN,
    platformRole: null,
    sessionVersion: 0,
  };

  const mspAdminInClientAuth: AuthContext = {
    ...clientAdminAuth,
    role: Role.MSP_ADMIN,
  };

  interface RecordedQbCall {
    selectArgs: unknown[][];
    withDeletedCalls: number;
    whereCalls: Array<{ clause: string; params?: Record<string, unknown> }>;
    orderByCalls: Array<[string, string]>;
    limitCalls: number[];
    offsetCalls: number[];
  }

  function createSequentialHarness(options?: {
    orgLookupResult?: Organization | null;
    itemsResult?: AuditLog[];
    rawCountResult?: { total?: unknown } | undefined;
    findOneResult?: AuditLog | null;
    failOnItems?: Error;
    failOnTotal?: Error;
  }) {
    const timeline: string[] = [];
    const qbCalls: RecordedQbCall[] = [];
    let inFlight = 0;
    let maxConcurrent = 0;

    const auditRecordMock = vi.fn().mockImplementation(async () => {
      timeline.push('audit_record');
    });
    const auditService = {
      record: auditRecordMock,
    } as unknown as AuditService;
    const scopeService = new AuditScopeService(auditService);

    const orgFindOneMock = vi.fn().mockImplementation(async () => {
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      timeline.push('org_lookup');
      await Promise.resolve();
      inFlight -= 1;
      return options?.orgLookupResult ?? null;
    });

    const managerQueryMock = vi.fn().mockImplementation(async (sql: string) => {
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      if (sql.trim() === 'SET TRANSACTION READ ONLY') {
        timeline.push('set_read_only');
      } else {
        timeline.push(`raw_query:${sql.trim()}`);
      }
      await Promise.resolve();
      inFlight -= 1;
      return [];
    });

    const createQueryBuilderMock = vi.fn().mockImplementation(() => {
      const record: RecordedQbCall = {
        selectArgs: [],
        withDeletedCalls: 0,
        whereCalls: [],
        orderByCalls: [],
        limitCalls: [],
        offsetCalls: [],
      };
      qbCalls.push(record);

      const qb = {
        withDeleted: vi.fn(() => {
          record.withDeletedCalls += 1;
          return qb;
        }),
        select: vi.fn((...args: unknown[]) => {
          record.selectArgs.push(args);
          return qb;
        }),
        leftJoin: vi.fn(() => qb),
        leftJoinAndSelect: vi.fn(() => qb),
        where: vi.fn((clause: string, params?: Record<string, unknown>) => {
          record.whereCalls.push({ clause, params });
          return qb;
        }),
        andWhere: vi.fn((clause: string, params?: Record<string, unknown>) => {
          record.whereCalls.push({ clause, params });
          return qb;
        }),
        orderBy: vi.fn((col: string, dir: string) => {
          record.orderByCalls.push([col, dir]);
          return qb;
        }),
        addOrderBy: vi.fn((col: string, dir: string) => {
          record.orderByCalls.push([col, dir]);
          return qb;
        }),
        limit: vi.fn((val: number) => {
          record.limitCalls.push(val);
          return qb;
        }),
        offset: vi.fn((val: number) => {
          record.offsetCalls.push(val);
          return qb;
        }),
        getMany: vi.fn(async () => {
          inFlight += 1;
          maxConcurrent = Math.max(maxConcurrent, inFlight);
          timeline.push('query_items');
          await Promise.resolve();
          inFlight -= 1;
          if (options?.failOnItems) {
            throw options.failOnItems;
          }
          return options?.itemsResult ?? [];
        }),
        getRawOne: vi.fn(async () => {
          inFlight += 1;
          maxConcurrent = Math.max(maxConcurrent, inFlight);
          timeline.push('query_total');
          await Promise.resolve();
          inFlight -= 1;
          if (options?.failOnTotal) {
            throw options.failOnTotal;
          }
          return options && 'rawCountResult' in options
            ? options.rawCountResult
            : { total: '0' };
        }),
        getOne: vi.fn(async () => {
          inFlight += 1;
          maxConcurrent = Math.max(maxConcurrent, inFlight);
          timeline.push('query_find_one');
          await Promise.resolve();
          inFlight -= 1;
          return options?.findOneResult ?? null;
        }),
      };

      return qb;
    });

    const manager = {
      query: managerQueryMock,
      createQueryBuilder: createQueryBuilderMock,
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

    const service = new AuditQueryService(dataSource, scopeService);

    return {
      service,
      transactionMock,
      managerQueryMock,
      orgFindOneMock,
      auditRecordMock,
      timeline,
      qbCalls,
      getMaxConcurrent: () => maxConcurrent,
    };
  }

  describe('list()', () => {
    it('abre REPEATABLE READ, ejecuta SET TRANSACTION READ ONLY primero y corre items y COUNT(*) secuencialmente sin ::int ni auditoría', async () => {
      const row = makeAuditLog();
      const harness = createSequentialHarness({
        itemsResult: [row],
        rawCountResult: { total: '1' },
      });

      const result = await harness.service.list(mspAdminAuth, {
        page: 1,
        limit: 20,
      });

      expect(harness.transactionMock).toHaveBeenCalledTimes(1);
      expect(harness.transactionMock).toHaveBeenCalledWith(
        'REPEATABLE READ',
        expect.any(Function),
      );
      expect(harness.getMaxConcurrent()).toBe(1);
      expect(harness.timeline).toEqual([
        'tx_start:REPEATABLE READ',
        'set_read_only',
        'query_items',
        'query_total',
        'tx_end',
      ]);
      expect(harness.auditRecordMock).not.toHaveBeenCalled();

      // Verifica ordenamiento determinístico y COUNT(*) sin ::int
      expect(harness.qbCalls[0]?.withDeletedCalls).toBe(1);
      expect(harness.qbCalls[0]?.orderByCalls).toEqual([
        ['auditLog.createdAt', 'DESC'],
        ['auditLog.id', 'DESC'],
      ]);
      expect(harness.qbCalls[1]?.selectArgs).toEqual([['COUNT(*)', 'total']]);

      expect(result.meta).toEqual({
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
      });
      expect(result.items).toHaveLength(1);
      expect(result.items[0]?.metadata).toEqual({
        email: 'u***@client.test',
        emailHash: 'hash-1',
      });
    });

    it('para CLIENT_ADMIN excluye ticket.comment_added con isInternal=true tanto en items como en COUNT(*)', async () => {
      const harness = createSequentialHarness({
        itemsResult: [],
        rawCountResult: { total: '0' },
      });

      await harness.service.list(clientAdminAuth, { page: 1, limit: 20 });

      for (const qbCall of harness.qbCalls) {
        expect(
          qbCall.whereCalls.some((w) =>
            w.clause.includes(`COALESCE("auditLog"."metadata"->>'isInternal'`),
          ),
        ).toBe(true);
      }
      expect(harness.auditRecordMock).not.toHaveBeenCalled();
    });

    it('para MSP_ADMIN en sesión CLIENT NO excluye ticket.comment_added internos', async () => {
      const internalRow = makeAuditLog({
        action: 'ticket.comment_added',
        entityType: 'Ticket',
        metadata: { code: 'TKT-0001', commentId: 'c1', isInternal: true },
      });
      const harness = createSequentialHarness({
        itemsResult: [internalRow],
        rawCountResult: { total: '1' },
      });

      const result = await harness.service.list(mspAdminInClientAuth, {
        page: 1,
        limit: 20,
      });

      for (const qbCall of harness.qbCalls) {
        expect(
          qbCall.whereCalls.some((w) =>
            w.clause.includes("metadata->>'isInternal'"),
          ),
        ).toBe(false);
      }
      expect(result.items).toHaveLength(1);
    });

    it('valida rango de fechas y offset seguro antes de abrir transacción', async () => {
      const harness = createSequentialHarness();

      await expect(
        harness.service.list(mspAdminAuth, {
          from: '2026-11-10T00:00:00Z',
          to: '2026-11-01T00:00:00Z',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        harness.service.list(mspAdminAuth, {
          from: '2026-01-01T00:00:00Z',
          to: '2026-06-01T00:00:00Z',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        harness.service.list(mspAdminAuth, {
          page: Number.MAX_SAFE_INTEGER,
          limit: 100,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(harness.transactionMock).not.toHaveBeenCalled();
    });

    it('rechaza COUNT(*) inválido mediante toSafeTotalInt con 500', async () => {
      const harness = createSequentialHarness({
        itemsResult: [],
        rawCountResult: { total: '-5' },
      });

      await expect(
        harness.service.list(mspAdminAuth, { page: 1, limit: 20 }),
      ).rejects.toThrow(InternalServerErrorException);
      expect(harness.timeline).toEqual([
        'tx_start:REPEATABLE READ',
        'set_read_only',
        'query_items',
        'query_total',
        'tx_end',
      ]);
    });

    it('en sesión MSP con ?organizationId fuera de ámbito cierra tx READ ONLY antes de registrar auth.cross_tenant_denied', async () => {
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
        harness.service.list(
          mspAdminAuth,
          { organizationId: otherClientId },
          { method: 'GET', ipAddress: '10.0.0.2', userAgent: 'vitest' },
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
        harness.service.list(mspAdminAuth, { organizationId: clientAId }),
      ).rejects.toThrow(NotFoundException);

      expect(harness.timeline).toEqual([
        'tx_start:REPEATABLE READ',
        'set_read_only',
        'org_lookup',
        'tx_end',
      ]);
      expect(harness.auditRecordMock).not.toHaveBeenCalled();
    });
  });

  describe('findOne()', () => {
    const logId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

    it('ejecuta dentro de REPEATABLE READ READ ONLY con withDeleted y no registra auditoría en lectura exitosa', async () => {
      const harness = createSequentialHarness({
        findOneResult: makeAuditLog({ id: logId }),
      });

      const result = await harness.service.findOne(mspAdminAuth, logId);

      expect(harness.transactionMock).toHaveBeenCalledWith(
        'REPEATABLE READ',
        expect.any(Function),
      );
      expect(harness.timeline).toEqual([
        'tx_start:REPEATABLE READ',
        'set_read_only',
        'query_find_one',
        'tx_end',
      ]);
      expect(harness.qbCalls[0]?.withDeletedCalls).toBe(1);
      expect(harness.auditRecordMock).not.toHaveBeenCalled();
      expect(result.id).toBe(logId);
    });

    it('si organizationId === null o es cross-tenant cierra tx READ ONLY y luego registra auth.cross_tenant_denied', async () => {
      const globalLogHarness = createSequentialHarness({
        findOneResult: makeAuditLog({
          id: logId,
          organizationId: null,
          organization: null,
        }),
      });

      await expect(
        globalLogHarness.service.findOne(mspAdminAuth, logId, {
          method: 'GET',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(globalLogHarness.timeline).toEqual([
        'tx_start:REPEATABLE READ',
        'set_read_only',
        'query_find_one',
        'tx_end',
        'audit_record',
      ]);
      expect(globalLogHarness.auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'AuditLog',
          entityId: logId,
          organizationId: mspId,
          metadata: { attemptedAuditLogId: logId, method: 'GET' },
        }),
      );
    });

    it('para CLIENT_ADMIN devuelve 404 sin auth.cross_tenant_denied ante ticket.comment_added interno, pero lo devuelve a MSP_ADMIN', async () => {
      const internalCommentLog = makeAuditLog({
        id: logId,
        organizationId: clientAId,
        action: 'ticket.comment_added',
        entityType: 'Ticket',
        metadata: { code: 'TKT-0001', commentId: 'c1', isInternal: true },
      });

      const clientHarness = createSequentialHarness({
        findOneResult: internalCommentLog,
      });
      await expect(
        clientHarness.service.findOne(clientAdminAuth, logId),
      ).rejects.toThrow(NotFoundException);
      expect(clientHarness.timeline).toEqual([
        'tx_start:REPEATABLE READ',
        'set_read_only',
        'query_find_one',
        'tx_end',
      ]);
      expect(clientHarness.auditRecordMock).not.toHaveBeenCalled();

      const mspInClientHarness = createSequentialHarness({
        findOneResult: internalCommentLog,
      });
      const visible = await mspInClientHarness.service.findOne(
        mspAdminInClientAuth,
        logId,
      );
      expect(visible.id).toBe(logId);
      expect(visible.metadata).toEqual({
        code: 'TKT-0001',
        commentId: 'c1',
        isInternal: true,
      });
    });

    it('si no existe el registro responde 404 sin registrar auth.cross_tenant_denied', async () => {
      const harness = createSequentialHarness({ findOneResult: null });

      await expect(
        harness.service.findOne(mspAdminAuth, logId),
      ).rejects.toThrow(NotFoundException);

      expect(harness.auditRecordMock).not.toHaveBeenCalled();
    });
  });
});
