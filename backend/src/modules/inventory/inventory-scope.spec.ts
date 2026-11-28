import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Repository } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../common/types/auth-context.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { InventoryScopeService } from './inventory-scope.service.js';

function makeOrg(overrides: Partial<Organization>): Organization {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Org',
    slug: 'org',
    type: OrganizationType.CLIENT,
    status: OrganizationStatus.ACTIVE,
    mspId: '11111111-1111-4111-8111-111111111111',
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Organization;
}

describe('InventoryScopeService', () => {
  const mspId = '11111111-1111-4111-8111-111111111111';
  const clientAId = '22222222-2222-4222-8222-222222222222';
  const clientBId = '33333333-3333-4333-8333-333333333333';
  const otherMspId = '44444444-4444-4444-8444-444444444444';
  const otherClientId = '55555555-5555-4555-8555-555555555555';
  const userId = '66666666-6666-4666-8666-666666666666';

  let findOneMock: ReturnType<typeof vi.fn>;
  let findMock: ReturnType<typeof vi.fn>;
  let auditRecordMock: ReturnType<typeof vi.fn>;
  let service: InventoryScopeService;

  beforeEach(() => {
    findOneMock = vi.fn();
    findMock = vi.fn();
    auditRecordMock = vi.fn().mockResolvedValue(undefined);

    const orgRepo = {
      findOne: findOneMock,
      find: findMock,
    } as unknown as Repository<Organization>;
    const auditService = {
      record: auditRecordMock,
    } as unknown as AuditService;

    service = new InventoryScopeService(orgRepo, auditService);
  });

  describe('PLATFORM_ADMIN y contexto incompleto', () => {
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

    it('rechaza PLATFORM_ADMIN con 403 en mutación y listado sin auditar cross-tenant', async () => {
      await expect(
        service.resolveForMutation(platformAuth, clientAId, {
          requireActive: true,
        }),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.resolveForList(platformAuth, undefined, {}),
      ).rejects.toThrow(ForbiddenException);

      expect(auditRecordMock).not.toHaveBeenCalled();
    });

    it('rechaza sesión sin orgId/role/mspId con 403', async () => {
      const incompleteAuth: AuthContext = {
        userId,
        sessionId: 'sess-1',
        familyId: 'fam-1',
        orgId: null,
        mspId: null,
        role: null,
        platformRole: null,
        sessionVersion: 0,
      };

      await expect(
        service.resolveForMutation(incompleteAuth, clientAId, {
          requireActive: true,
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('Sesión MSP (MSP_ADMIN / MSP_TECHNICIAN)', () => {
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

    const mspTechAuth: AuthContext = {
      ...mspAdminAuth,
      role: Role.MSP_TECHNICIAN,
    };

    it('exige organizationId en mutación (400 si falta)', async () => {
      await expect(
        service.resolveForMutation(mspAdminAuth, undefined, {
          requireActive: true,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('permite mutar sobre CLIENT ACTIVE perteneciente a su MSP (MSP_ADMIN y MSP_TECHNICIAN)', async () => {
      const clientA = makeOrg({
        id: clientAId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId,
      });
      findOneMock.mockResolvedValue(clientA);

      const resolvedAdmin = await service.resolveForMutation(
        mspAdminAuth,
        clientAId,
        { requireActive: true },
      );
      expect(resolvedAdmin).toEqual({
        actorRole: Role.MSP_ADMIN,
        targetOrg: clientA,
      });

      const resolvedTech = await service.resolveForMutation(
        mspTechAuth,
        clientAId,
        { requireActive: true },
      );
      expect(resolvedTech).toEqual({
        actorRole: Role.MSP_TECHNICIAN,
        targetOrg: clientA,
      });
    });

    it('rechaza con 409 en mutación sobre CLIENT SUSPENDED si requireActive=true y permite lectura si requireActive=false', async () => {
      const suspendedClient = makeOrg({
        id: clientAId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId,
      });
      findOneMock.mockResolvedValue(suspendedClient);

      await expect(
        service.resolveForMutation(mspAdminAuth, clientAId, {
          requireActive: true,
        }),
      ).rejects.toThrow(ConflictException);

      const readScope = await service.resolveForMutation(
        mspTechAuth,
        clientAId,
        { requireActive: false },
      );
      expect(readScope.targetOrg).toBe(suspendedClient);
    });

    it('responde 404 y audita auth.cross_tenant_denied si CLIENT pertenece a otra MSP o el objetivo es MSP', async () => {
      findOneMock.mockResolvedValueOnce(
        makeOrg({
          id: otherClientId,
          type: OrganizationType.CLIENT,
          mspId: otherMspId,
        }),
      );

      await expect(
        service.resolveForMutation(
          mspAdminAuth,
          otherClientId,
          { requireActive: true },
          { method: 'POST', ipAddress: '127.0.0.1', userAgent: 'vitest' },
        ),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'Organization',
          entityId: otherClientId,
          actorUserId: userId,
          organizationId: mspId,
        }),
      );

      auditRecordMock.mockClear();
      findOneMock.mockResolvedValueOnce(
        makeOrg({ id: mspId, type: OrganizationType.MSP, mspId: null }),
      );

      await expect(
        service.resolveForMutation(mspTechAuth, mspId, {
          requireActive: true,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'Organization',
          entityId: mspId,
        }),
      );
    });

    it('en listado sin organizationId agrega todas las CLIENT del MSP (incluidas SUSPENDED)', async () => {
      findMock.mockResolvedValue([{ id: clientAId }, { id: clientBId }]);

      const result = await service.resolveForList(mspTechAuth, undefined, {});
      expect(result).toEqual({
        actorRole: Role.MSP_TECHNICIAN,
        clientOrgIds: [clientAId, clientBId],
      });
      expect(findMock).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { mspId, type: OrganizationType.CLIENT },
          withDeleted: false,
        }),
      );
    });

    it('en listado con organizationId valida pertenencia y permite CLIENT SUSPENDED', async () => {
      const suspendedClient = makeOrg({
        id: clientBId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId,
      });
      findOneMock.mockResolvedValueOnce(suspendedClient);

      const result = await service.resolveForList(mspAdminAuth, clientBId, {});
      expect(result).toEqual({
        actorRole: Role.MSP_ADMIN,
        clientOrgIds: [clientBId],
        targetOrg: suspendedClient,
      });
    });

    it('en listado con organizationId fuera de ámbito responde 404 y audita cross-tenant', async () => {
      findOneMock.mockResolvedValueOnce(
        makeOrg({
          id: otherClientId,
          type: OrganizationType.CLIENT,
          mspId: otherMspId,
        }),
      );

      await expect(
        service.resolveForList(mspAdminAuth, otherClientId, {}),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'Organization',
          entityId: otherClientId,
        }),
      );
    });
  });

  describe('Sesión CLIENT (CLIENT_ADMIN / CLIENT_USER / MSP_* en CLIENT)', () => {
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

    const clientUserAuth: AuthContext = {
      ...clientAdminAuth,
      role: Role.CLIENT_USER,
    };

    it('opera sobre auth.orgId cuando requestedOrgId se omite o coincide', async () => {
      const clientA = makeOrg({
        id: clientAId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId,
      });
      findOneMock.mockResolvedValue(clientA);

      const resolvedWithoutOrg = await service.resolveForMutation(
        clientAdminAuth,
        undefined,
        { requireActive: true },
      );
      expect(resolvedWithoutOrg).toEqual({
        actorRole: Role.CLIENT_ADMIN,
        targetOrg: clientA,
      });

      const resolvedList = await service.resolveForList(
        clientUserAuth,
        clientAId,
        {},
      );
      expect(resolvedList).toEqual({
        actorRole: Role.CLIENT_USER,
        clientOrgIds: [clientAId],
      });
    });

    it('responde 404 y audita auth.cross_tenant_denied si requestedOrgId difiere de auth.orgId', async () => {
      await expect(
        service.resolveForMutation(clientAdminAuth, clientBId, {
          requireActive: true,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'Organization',
          entityId: clientBId,
          organizationId: clientAId,
        }),
      );

      auditRecordMock.mockClear();

      await expect(
        service.resolveForList(clientUserAuth, clientBId, {}),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'Organization',
          entityId: clientBId,
          organizationId: clientAId,
        }),
      );
    });

    it('rechaza con 409 si la CLIENT está SUSPENDED y requireActive=true', async () => {
      findOneMock.mockResolvedValueOnce(
        makeOrg({
          id: clientAId,
          type: OrganizationType.CLIENT,
          status: OrganizationStatus.SUSPENDED,
          mspId,
        }),
      );

      await expect(
        service.resolveForMutation(clientAdminAuth, undefined, {
          requireActive: true,
        }),
      ).rejects.toThrow(ConflictException);
    });
  });
});
