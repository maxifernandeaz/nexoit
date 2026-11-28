import { ConflictException } from '@nestjs/common';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../common/types/auth-context.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { PasswordPolicyService } from '../auth/password-policy.service.js';
import { UserScopeService } from './user-scope.service.js';
import { UserSessionRevocationService } from './user-session-revocation.service.js';
import { LAST_MSP_ADMIN_MESSAGE } from './users.constants.js';
import { UsersService } from './users.service.js';

describe('UsersService (unit) - último MSP_ADMIN activo', () => {
  const mspId = '11111111-1111-4111-8111-111111111111';
  const actorId = '22222222-2222-4222-8222-222222222222';
  const targetId = '33333333-3333-4333-8333-333333333333';

  const auth: AuthContext = {
    userId: actorId,
    orgId: mspId,
    mspId,
    role: Role.MSP_ADMIN,
    platformRole: null,
    sessionVersion: 0,
    sessionId: '55555555-5555-4555-8555-555555555555',
    familyId: '66666666-6666-4666-8666-666666666666',
  };

  const mspOrg = {
    id: mspId,
    type: OrganizationType.MSP,
    status: OrganizationStatus.ACTIVE,
    mspId: null,
    deletedAt: null,
  } as Organization;

  function createServiceWithOtherAdminCount(otherActiveAdmins: number): {
    service: UsersService;
    saveSpy: ReturnType<typeof vi.fn>;
  } {
    const targetUser = {
      id: targetId,
      email: 'last-admin@msp.com',
      fullName: 'Last Admin',
      isActive: true,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as User;

    const targetMembership = {
      id: '44444444-4444-4444-8444-444444444444',
      userId: targetId,
      organizationId: mspId,
      role: Role.MSP_ADMIN,
      isActive: true,
      user: targetUser,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as Membership;

    const saveSpy = vi.fn();

    const firstQb = {
      innerJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getOne: vi.fn().mockResolvedValue(targetMembership),
    };

    const countQb = {
      innerJoin: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getCount: vi.fn().mockResolvedValue(otherActiveAdmins),
    };

    const createQueryBuilder = vi
      .fn()
      .mockReturnValueOnce(firstQb)
      .mockReturnValueOnce(countQb);

    const manager = {
      query: vi.fn().mockResolvedValue(undefined),
      getRepository: vi.fn().mockReturnValue({
        createQueryBuilder,
        save: saveSpy,
      }),
    } as unknown as EntityManager;

    const dataSource = {
      transaction: vi.fn(
        async (cb: (em: EntityManager) => Promise<unknown>) => cb(manager),
      ),
    } as unknown as DataSource;

    const userScopeService = {
      resolveForUsers: vi.fn().mockResolvedValue({
        actorRole: Role.MSP_ADMIN,
        targetOrg: mspOrg,
      }),
      assertRoleOperationAllowed: vi.fn(),
    } as unknown as UserScopeService;

    const service = new UsersService(
      dataSource,
      {} as Repository<User>,
      {} as Repository<Membership>,
      userScopeService,
      {} as UserSessionRevocationService,
      {} as PasswordPolicyService,
      { record: vi.fn() } as unknown as AuditService,
    );

    return { service, saveSpy };
  }

  it('rechaza con 409 al intentar desactivar al último MSP_ADMIN activo', async () => {
    const { service, saveSpy } = createServiceWithOtherAdminCount(0);

    await expect(
      service.updateMembership(auth, targetId, { isActive: false }),
    ).rejects.toThrow(new ConflictException(LAST_MSP_ADMIN_MESSAGE));

    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('rechaza con 409 al intentar degradar a MSP_TECHNICIAN al último MSP_ADMIN activo', async () => {
    const { service, saveSpy } = createServiceWithOtherAdminCount(0);

    await expect(
      service.updateMembership(auth, targetId, { role: Role.MSP_TECHNICIAN }),
    ).rejects.toThrow(new ConflictException(LAST_MSP_ADMIN_MESSAGE));

    expect(saveSpy).not.toHaveBeenCalled();
  });
});
