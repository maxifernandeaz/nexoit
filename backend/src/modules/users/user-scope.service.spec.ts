import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Repository } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { UserScopeService } from './user-scope.service.js';

function makeOrg(overrides: Partial<Organization>): Organization {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Org',
    slug: 'org',
    type: OrganizationType.MSP,
    status: OrganizationStatus.ACTIVE,
    mspId: null,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Organization;
}

describe('UserScopeService', () => {
  const mspId = '11111111-1111-4111-8111-111111111111';
  const clientId = '22222222-2222-4222-8222-222222222222';
  const otherMspId = '33333333-3333-4333-8333-333333333333';
  const otherClientId = '44444444-4444-4444-8444-444444444444';
  const userId = '55555555-5555-4555-8555-555555555555';

  let findOneMock: ReturnType<typeof vi.fn>;
  let auditRecordMock: ReturnType<typeof vi.fn>;
  let service: UserScopeService;

  beforeEach(() => {
    findOneMock = vi.fn();
    auditRecordMock = vi.fn().mockResolvedValue(undefined);

    const orgRepo = {
      findOne: findOneMock,
    } as unknown as Repository<Organization>;
    const auditService = {
      record: auditRecordMock,
    } as unknown as AuditService;

    service = new UserScopeService(orgRepo, auditService);
  });

  describe('PLATFORM_ADMIN', () => {
    const platformAuth: AuthContext = {
      userId,
      sessionId: null,
      familyId: null,
      orgId: null,
      mspId: null,
      role: null,
      platformRole: Role.PLATFORM_ADMIN,
      sessionVersion: 0,
    };

    it('rechaza con 403 en /api/users', async () => {
      await expect(
        service.resolveForUsers(platformAuth, mspId, { requireActive: false }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('exige organizationId en /api/invitations (400)', async () => {
      await expect(
        service.resolveForInvitations(platformAuth, undefined, {
          requireActive: true,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('responde 404 y audita auth.cross_tenant_denied si la organización es CLIENT', async () => {
      findOneMock.mockResolvedValue(
        makeOrg({ id: clientId, type: OrganizationType.CLIENT, mspId }),
      );

      await expect(
        service.resolveForInvitations(platformAuth, clientId, {
          requireActive: true,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'Organization',
          entityId: clientId,
          actorUserId: userId,
        }),
      );
    });

    it('responde 409 si la MSP está SUSPENDED y requireActive=true', async () => {
      findOneMock.mockResolvedValue(
        makeOrg({ id: mspId, status: OrganizationStatus.SUSPENDED }),
      );

      await expect(
        service.resolveForInvitations(platformAuth, mspId, {
          requireActive: true,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('permite solo rol MSP_ADMIN en bootstrap y rechaza otros roles con 403', () => {
      const mspOrg = makeOrg({ id: mspId, type: OrganizationType.MSP });

      expect(() =>
        service.assertRoleOperationAllowed(
          Role.PLATFORM_ADMIN,
          mspOrg,
          Role.MSP_ADMIN,
        ),
      ).not.toThrow();

      expect(() =>
        service.assertRoleOperationAllowed(
          Role.PLATFORM_ADMIN,
          mspOrg,
          Role.MSP_TECHNICIAN,
        ),
      ).toThrow(ForbiddenException);
    });
  });

  describe('MSP_ADMIN', () => {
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

    it('rechaza con 403 si la sesión activa de MSP_ADMIN está en una CLIENT', async () => {
      findOneMock.mockResolvedValue(
        makeOrg({ id: clientId, type: OrganizationType.CLIENT, mspId }),
      );

      await expect(
        service.resolveForUsers(
          { ...mspAdminAuth, orgId: clientId },
          undefined,
          { requireActive: false },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('permite lectura sobre CLIENT SUSPENDED de su MSP cuando requireActive=false', async () => {
      findOneMock
        .mockResolvedValueOnce(
          makeOrg({ id: mspId, type: OrganizationType.MSP }),
        )
        .mockResolvedValueOnce(
          makeOrg({
            id: clientId,
            type: OrganizationType.CLIENT,
            mspId,
            status: OrganizationStatus.SUSPENDED,
          }),
        );

      const resolved = await service.resolveForUsers(mspAdminAuth, clientId, {
        requireActive: false,
      });

      expect(resolved.targetOrg.id).toBe(clientId);
      expect(resolved.actorRole).toBe(Role.MSP_ADMIN);
    });

    it('rechaza con 409 mutación sobre CLIENT SUSPENDED cuando requireActive=true', async () => {
      findOneMock
        .mockResolvedValueOnce(
          makeOrg({ id: mspId, type: OrganizationType.MSP }),
        )
        .mockResolvedValueOnce(
          makeOrg({
            id: clientId,
            type: OrganizationType.CLIENT,
            mspId,
            status: OrganizationStatus.SUSPENDED,
          }),
        );

      await expect(
        service.resolveForInvitations(mspAdminAuth, clientId, {
          requireActive: true,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('responde 404 y audita auth.cross_tenant_denied para CLIENT de otra MSP', async () => {
      findOneMock
        .mockResolvedValueOnce(
          makeOrg({ id: mspId, type: OrganizationType.MSP }),
        )
        .mockResolvedValueOnce(
          makeOrg({
            id: otherClientId,
            type: OrganizationType.CLIENT,
            mspId: otherMspId,
          }),
        );

      await expect(
        service.resolveForUsers(mspAdminAuth, otherClientId, {
          requireActive: false,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityId: otherClientId,
        }),
      );
    });
  });

  describe('CLIENT_ADMIN', () => {
    const clientAdminAuth: AuthContext = {
      userId,
      sessionId: 'sess-2',
      familyId: 'fam-2',
      orgId: clientId,
      mspId,
      role: Role.CLIENT_ADMIN,
      platformRole: null,
      sessionVersion: 0,
    };

    it('responde 404 y audita auth.cross_tenant_denied si organizationId difiere de auth.orgId', async () => {
      await expect(
        service.resolveForUsers(clientAdminAuth, otherClientId, {
          requireActive: false,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityId: otherClientId,
        }),
      );
    });

    it('permite solo rol CLIENT_USER y rechaza CLIENT_ADMIN y roles MSP con 403', () => {
      const clientOrg = makeOrg({
        id: clientId,
        type: OrganizationType.CLIENT,
        mspId,
      });

      expect(() =>
        service.assertRoleOperationAllowed(
          Role.CLIENT_ADMIN,
          clientOrg,
          Role.CLIENT_USER,
        ),
      ).not.toThrow();

      expect(() =>
        service.assertRoleOperationAllowed(
          Role.CLIENT_ADMIN,
          clientOrg,
          Role.CLIENT_ADMIN,
        ),
      ).toThrow(ForbiddenException);

      expect(() =>
        service.assertRoleOperationAllowed(
          Role.CLIENT_ADMIN,
          clientOrg,
          Role.MSP_ADMIN,
        ),
      ).toThrow(ForbiddenException);
    });
  });

  describe('MSP_TECHNICIAN y CLIENT_USER', () => {
    it('rechaza con 403 a MSP_TECHNICIAN y CLIENT_USER', async () => {
      const techAuth: AuthContext = {
        userId,
        sessionId: 'sess-3',
        familyId: 'fam-3',
        orgId: mspId,
        mspId,
        role: Role.MSP_TECHNICIAN,
        platformRole: null,
        sessionVersion: 0,
      };
      const clientUserAuth: AuthContext = {
        ...techAuth,
        orgId: clientId,
        role: Role.CLIENT_USER,
      };

      await expect(
        service.resolveForUsers(techAuth, undefined, { requireActive: false }),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.resolveForInvitations(clientUserAuth, undefined, {
          requireActive: false,
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
