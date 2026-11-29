import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../common/types/auth-context.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { DashboardScopeService } from './dashboard-scope.service.js';

function makeOrg(overrides: Partial<Organization>): Organization {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Client Org',
    slug: 'client-org',
    type: OrganizationType.CLIENT,
    status: OrganizationStatus.ACTIVE,
    mspId: '11111111-1111-4111-8111-111111111111',
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Organization;
}

describe('DashboardScopeService', () => {
  const mspId = '11111111-1111-4111-8111-111111111111';
  const clientAId = '22222222-2222-4222-8222-222222222222';
  const clientBId = '33333333-3333-4333-8333-333333333333';
  const otherMspId = '44444444-4444-4444-8444-444444444444';
  const otherClientId = '55555555-5555-4555-8555-555555555555';
  const userId = '66666666-6666-4666-8666-666666666666';

  let auditRecordMock: ReturnType<typeof vi.fn>;
  let orgFindOneMock: ReturnType<typeof vi.fn>;
  let mockManager: EntityManager;
  let service: DashboardScopeService;

  beforeEach(() => {
    auditRecordMock = vi.fn().mockResolvedValue(undefined);
    orgFindOneMock = vi.fn();
    mockManager = {
      getRepository: vi.fn().mockReturnValue({
        findOne: orgFindOneMock,
      }),
    } as unknown as EntityManager;

    const auditService = {
      record: auditRecordMock,
    } as unknown as AuditService;

    service = new DashboardScopeService(auditService);
  });

  describe('PLATFORM_ADMIN y contexto inválido', () => {
    it('rechaza PLATFORM_ADMIN con 403 sin registrar auditoría cross-tenant', async () => {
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

      await expect(
        service.resolveInitialScope(platformAuth, undefined),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.resolveInitialScope(platformAuth, clientAId),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.resolveMspOrganizationInTransaction(
          platformAuth,
          clientAId,
          mockManager,
        ),
      ).rejects.toThrow(ForbiddenException);

      expect(auditRecordMock).not.toHaveBeenCalled();
    });

    it('rechaza contextos sin orgId/mspId/role válidos con 403', async () => {
      const incompleteAuth: AuthContext = {
        userId,
        sessionId: 'sess-1',
        familyId: 'fam-1',
        orgId: null,
        mspId: mspId,
        role: Role.MSP_ADMIN,
        platformRole: null,
        sessionVersion: 0,
      };

      await expect(
        service.resolveInitialScope(incompleteAuth, undefined),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('Sesión MSP (orgId === mspId)', () => {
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

    it('sin organizationId resuelve vista agregada MSP para MSP_ADMIN y MSP_TECHNICIAN', async () => {
      for (const auth of [mspAdminAuth, mspTechAuth]) {
        await expect(
          service.resolveInitialScope(auth, undefined),
        ).resolves.toEqual({
          kind: 'ready',
          resolved: {
            scope: 'MSP',
            mspId,
            organizationId: null,
            actorRole: auth.role,
            requesterUserId: null,
          },
        });
      }
      expect(auditRecordMock).not.toHaveBeenCalled();
    });

    it('con organizationId delega la validación al snapshot transaccional sin auditar previamente', async () => {
      await expect(
        service.resolveInitialScope(mspAdminAuth, clientAId),
      ).resolves.toEqual({
        kind: 'requires_msp_org_lookup',
        requestedOrganizationId: clientAId,
      });
      expect(auditRecordMock).not.toHaveBeenCalled();
    });

    it('en transacción valida CLIENT ACTIVE y CLIENT SUSPENDED pertenecientes a la MSP', async () => {
      const activeClient = makeOrg({
        id: clientAId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId,
      });
      const suspendedClient = makeOrg({
        id: clientBId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId,
      });

      orgFindOneMock.mockResolvedValueOnce(activeClient);
      await expect(
        service.resolveMspOrganizationInTransaction(
          mspAdminAuth,
          clientAId,
          mockManager,
        ),
      ).resolves.toEqual({
        status: 'resolved',
        resolved: {
          scope: 'CLIENT',
          mspId,
          organizationId: clientAId,
          actorRole: Role.MSP_ADMIN,
          requesterUserId: null,
        },
      });

      expect(orgFindOneMock).toHaveBeenCalledWith({
        where: { id: clientAId },
        withDeleted: false,
      });

      orgFindOneMock.mockResolvedValueOnce(suspendedClient);
      await expect(
        service.resolveMspOrganizationInTransaction(
          mspTechAuth,
          clientBId,
          mockManager,
        ),
      ).resolves.toEqual({
        status: 'resolved',
        resolved: {
          scope: 'CLIENT',
          mspId,
          organizationId: clientBId,
          actorRole: Role.MSP_TECHNICIAN,
          requesterUserId: null,
        },
      });
    });

    it('en transacción distingue not_found (inexistente/eliminada) de cross_tenant_denied sin escribir auditoría dentro de la tx', async () => {
      orgFindOneMock.mockResolvedValueOnce(null);
      await expect(
        service.resolveMspOrganizationInTransaction(
          mspAdminAuth,
          clientAId,
          mockManager,
        ),
      ).resolves.toEqual({ status: 'not_found' });

      orgFindOneMock.mockResolvedValueOnce(
        makeOrg({
          id: otherClientId,
          type: OrganizationType.CLIENT,
          mspId: otherMspId,
        }),
      );
      await expect(
        service.resolveMspOrganizationInTransaction(
          mspAdminAuth,
          otherClientId,
          mockManager,
        ),
      ).resolves.toEqual({
        status: 'cross_tenant_denied',
        attemptedOrganizationId: otherClientId,
      });

      orgFindOneMock.mockResolvedValueOnce(
        makeOrg({
          id: mspId,
          type: OrganizationType.MSP,
          mspId: null,
        }),
      );
      await expect(
        service.resolveMspOrganizationInTransaction(
          mspTechAuth,
          mspId,
          mockManager,
        ),
      ).resolves.toEqual({
        status: 'cross_tenant_denied',
        attemptedOrganizationId: mspId,
      });

      expect(auditRecordMock).not.toHaveBeenCalled();
    });
  });

  describe('Sesión CLIENT (orgId !== mspId)', () => {
    const mspAdminInClientAuth: AuthContext = {
      userId,
      sessionId: 'sess-2',
      familyId: 'fam-2',
      orgId: clientAId,
      mspId,
      role: Role.MSP_ADMIN,
      platformRole: null,
      sessionVersion: 0,
    };

    const mspTechInClientAuth: AuthContext = {
      ...mspAdminInClientAuth,
      role: Role.MSP_TECHNICIAN,
    };

    const clientAdminAuth: AuthContext = {
      ...mspAdminInClientAuth,
      role: Role.CLIENT_ADMIN,
    };

    const clientUserAuth: AuthContext = {
      ...mspAdminInClientAuth,
      role: Role.CLIENT_USER,
    };

    it('acota siempre la sesión CLIENT a auth.orgId y exige requesterUserId únicamente para CLIENT_USER', async () => {
      for (const auth of [
        mspAdminInClientAuth,
        mspTechInClientAuth,
        clientAdminAuth,
      ]) {
        await expect(
          service.resolveInitialScope(auth, undefined),
        ).resolves.toEqual({
          kind: 'ready',
          resolved: {
            scope: 'CLIENT',
            mspId,
            organizationId: clientAId,
            actorRole: auth.role,
            requesterUserId: null,
          },
        });
      }

      await expect(
        service.resolveInitialScope(clientUserAuth, clientAId),
      ).resolves.toEqual({
        kind: 'ready',
        resolved: {
          scope: 'CLIENT',
          mspId,
          organizationId: clientAId,
          actorRole: Role.CLIENT_USER,
          requesterUserId: userId,
        },
      });

      expect(auditRecordMock).not.toHaveBeenCalled();
    });

    it('bloquea cualquier intento de ampliar ámbito desde sesión CLIENT (incluyendo su mspId u otra CLIENT) con 404 y auth.cross_tenant_denied', async () => {
      for (const [auth, attemptedOrgId] of [
        [mspAdminInClientAuth, mspId],
        [mspTechInClientAuth, clientBId],
        [clientAdminAuth, mspId],
        [clientUserAuth, otherClientId],
      ] as const) {
        auditRecordMock.mockClear();

        await expect(
          service.resolveInitialScope(auth, attemptedOrgId, {
            method: 'get',
            ipAddress: '127.0.0.1',
            userAgent: 'vitest',
          }),
        ).rejects.toThrow(NotFoundException);

        expect(auditRecordMock).toHaveBeenCalledTimes(1);
        expect(auditRecordMock).toHaveBeenCalledWith({
          action: 'auth.cross_tenant_denied',
          entityType: 'Organization',
          entityId: attemptedOrgId,
          actorUserId: userId,
          organizationId: clientAId,
          metadata: {
            attemptedOrganizationId: attemptedOrgId,
            method: 'GET',
          },
          ipAddress: '127.0.0.1',
          userAgent: 'vitest',
        });
      }
    });

    it('no propaga errores de AuditService al registrar auth.cross_tenant_denied', async () => {
      auditRecordMock.mockRejectedValueOnce(new Error('audit db down'));

      await expect(
        service.resolveInitialScope(clientUserAuth, clientBId),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
