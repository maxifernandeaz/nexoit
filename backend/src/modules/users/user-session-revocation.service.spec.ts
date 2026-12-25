import { describe, expect, it, vi } from 'vitest';
import { EntityManager } from 'typeorm';
import { OrganizationType, Role } from '../../database/entities/enums.js';
import { SessionService } from '../auth/session.service.js';
import { UserSessionRevocationService } from './user-session-revocation.service.js';

type QueryBuilderMock = {
  update: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
  where: ReturnType<typeof vi.fn>;
  andWhere: ReturnType<typeof vi.fn>;
  execute: ReturnType<typeof vi.fn>;
};

function createQueryBuilderMock(affectedList: number[]): {
  manager: EntityManager;
  builders: QueryBuilderMock[];
} {
  const builders: QueryBuilderMock[] = [];
  let callIndex = 0;

  const manager = {
    createQueryBuilder: vi.fn(() => {
      const affected = affectedList[callIndex] ?? 0;
      callIndex += 1;
      const qb: QueryBuilderMock = {
        update: vi.fn(),
        set: vi.fn(),
        where: vi.fn(),
        andWhere: vi.fn(),
        execute: vi
          .fn<() => Promise<{ affected: number }>>()
          .mockResolvedValue({
            affected,
          }),
      };
      qb.update.mockReturnValue(qb);
      qb.set.mockReturnValue(qb);
      qb.where.mockReturnValue(qb);
      qb.andWhere.mockReturnValue(qb);
      builders.push(qb);
      return qb;
    }),
  } as unknown as EntityManager;

  return { manager, builders };
}

describe('UserSessionRevocationService', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const orgId1 = '22222222-2222-4222-8222-222222222222';
  const orgId2 = '33333333-3333-4333-8333-333333333333';

  it('retorna 0 sin ejecutar queries cuando organizationIds está vacío', async () => {
    const { manager, builders } = createQueryBuilderMock([]);
    const sessionService = {
      getSelectableOrganizations: vi.fn(),
    } as unknown as SessionService;
    const service = new UserSessionRevocationService(sessionService);

    const result = await service.revokeForUserInOrganizations(
      manager,
      userId,
      [],
    );

    expect(result).toEqual({
      revokedTenantSessions: 0,
      revokedPendingSessions: 0,
    });
    expect(builders).toHaveLength(0);
    expect(sessionService.getSelectableOrganizations).not.toHaveBeenCalled();
  });

  it('filtra estrictamente por userId y organizationIds y revoca pendientes si no quedan orgs seleccionables', async () => {
    const { manager, builders } = createQueryBuilderMock([2, 1]);
    const sessionService = {
      getSelectableOrganizations: vi
        .fn<SessionService['getSelectableOrganizations']>()
        .mockResolvedValue([]),
    } as unknown as SessionService;
    const service = new UserSessionRevocationService(sessionService);
    const now = new Date('2026-11-27T00:00:00.000Z');

    const result = await service.revokeForUserInOrganizations(
      manager,
      userId,
      [orgId1],
      now,
    );

    expect(result).toEqual({
      revokedTenantSessions: 2,
      revokedPendingSessions: 1,
    });
    expect(builders).toHaveLength(2);
    expect(builders[0]?.where).toHaveBeenCalledWith('userId = :userId', {
      userId,
    });
    expect(builders[0]?.andWhere).toHaveBeenCalledWith(
      'organizationId IN (:...organizationIds)',
      { organizationIds: [orgId1] },
    );
    expect(builders[0]?.andWhere).toHaveBeenCalledWith('revokedAt IS NULL');
    expect(builders[1]?.where).toHaveBeenCalledWith('userId = :userId', {
      userId,
    });
    expect(builders[1]?.andWhere).toHaveBeenCalledWith(
      'organizationId IS NULL',
    );
    expect(builders[1]?.andWhere).toHaveBeenCalledWith('revokedAt IS NULL');
  });

  it('conserva sesiones pendientes si el usuario mantiene otra organización seleccionable', async () => {
    const { manager, builders } = createQueryBuilderMock([3]);
    const sessionService = {
      getSelectableOrganizations: vi
        .fn<SessionService['getSelectableOrganizations']>()
        .mockResolvedValue([
          {
            id: orgId2,
            name: 'Otra Org',
            slug: 'otra-org',
            type: OrganizationType.CLIENT,
            mspId: orgId1,
            role: Role.CLIENT_USER,
          },
        ]),
    } as unknown as SessionService;
    const service = new UserSessionRevocationService(sessionService);

    const result = await service.revokeForUserInOrganizations(manager, userId, [
      orgId1,
    ]);

    expect(result).toEqual({
      revokedTenantSessions: 3,
      revokedPendingSessions: 0,
    });
    expect(builders).toHaveLength(1);
  });

  it('revokeAllForUser revoca todas las sesiones activas filtrando estrictamente por userId', async () => {
    const { manager, builders } = createQueryBuilderMock([4]);
    const sessionService = {
      getSelectableOrganizations: vi.fn(),
    } as unknown as SessionService;
    const service = new UserSessionRevocationService(sessionService);
    const now = new Date('2026-11-27T00:00:00.000Z');

    const affected = await service.revokeAllForUser(manager, userId, now);

    expect(affected).toBe(4);
    expect(builders).toHaveLength(1);
    expect(builders[0]?.set).toHaveBeenCalledWith({ revokedAt: now });
    expect(builders[0]?.where).toHaveBeenCalledWith('userId = :userId', {
      userId,
    });
    expect(builders[0]?.andWhere).toHaveBeenCalledWith('revokedAt IS NULL');
  });
});
