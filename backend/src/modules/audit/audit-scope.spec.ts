import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../common/types/auth-context.js';
import type { AuditLog } from '../../database/entities/audit-log.entity.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import type { Organization } from '../../database/entities/organization.entity.js';
import { AuditScopeService } from './audit-scope.service.js';
import { AuditService } from './audit.service.js';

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

describe('AuditScopeService', () => {
  const mspId = '11111111-1111-4111-8111-111111111111';
  const clientAId = '22222222-2222-4222-8222-222222222222';
  const clientBId = '33333333-3333-4333-8333-333333333333';
  const otherMspId = '44444444-4444-4444-8444-444444444444';
  const otherClientId = '55555555-5555-4555-8555-555555555555';
  const userId = '66666666-6666-4666-8666-666666666666';

  let auditRecordMock: ReturnType<typeof vi.fn>;
  let orgFindOneMock: ReturnType<typeof vi.fn>;
  let mockManager: EntityManager;
  let service: AuditScopeService;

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

    service = new AuditScopeService(auditService);
  });

  describe('Denegación 403 por rol o contexto inválido', () => {
    it('rechaza PLATFORM_ADMIN, MSP_TECHNICIAN y CLIENT_USER con 403 sin auditoría cross-tenant', async () => {
      const platformAdminAuth: AuthContext = {
        userId,
        sessionId: null,
        familyId: null,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
        sessionVersion: 0,
      };
      const mspTechAuth: AuthContext = {
        userId,
        sessionId: 's1',
        familyId: 'f1',
        orgId: mspId,
        mspId,
        role: Role.MSP_TECHNICIAN,
        platformRole: null,
        sessionVersion: 0,
      };
      const clientUserAuth: AuthContext = {
        userId,
        sessionId: 's2',
        familyId: 'f2',
        orgId: clientAId,
        mspId,
        role: Role.CLIENT_USER,
        platformRole: null,
        sessionVersion: 0,
      };

      for (const auth of [platformAdminAuth, mspTechAuth, clientUserAuth]) {
        expect(() => service.assertAuditAccessContext(auth)).toThrow(
          ForbiddenException,
        );
        await expect(
          service.resolveInitialListScope(auth, undefined),
        ).rejects.toThrow(ForbiddenException);
        await expect(
          service.resolveMspOrganizationInTransaction(
            auth,
            clientAId,
            mockManager,
          ),
        ).rejects.toThrow(ForbiddenException);
      }

      expect(auditRecordMock).not.toHaveBeenCalled();
    });

    it('rechaza contextos incompletos o CLIENT_ADMIN en sesión MSP con 403', () => {
      const missingOrgAuth: AuthContext = {
        userId,
        sessionId: 's1',
        familyId: 'f1',
        orgId: null,
        mspId,
        role: Role.MSP_ADMIN,
        platformRole: null,
        sessionVersion: 0,
      };
      const clientAdminInMspSession: AuthContext = {
        userId,
        sessionId: 's1',
        familyId: 'f1',
        orgId: mspId,
        mspId,
        role: Role.CLIENT_ADMIN,
        platformRole: null,
        sessionVersion: 0,
      };

      expect(() => service.assertAuditAccessContext(missingOrgAuth)).toThrow(
        ForbiddenException,
      );
      expect(() =>
        service.assertAuditAccessContext(clientAdminInMspSession),
      ).toThrow(ForbiddenException);
    });
  });

  describe('Sesión MSP (orgId === mspId)', () => {
    const mspAdminAuth: AuthContext = {
      userId,
      sessionId: 's1',
      familyId: 'f1',
      orgId: mspId,
      mspId,
      role: Role.MSP_ADMIN,
      platformRole: null,
      sessionVersion: 0,
    };

    it('sin ?organizationId resuelve ámbito agregado MSP sin auditar', async () => {
      await expect(
        service.resolveInitialListScope(mspAdminAuth, undefined),
      ).resolves.toEqual({
        kind: 'ready',
        resolved: {
          kind: 'msp_aggregated',
          mspId,
          actorRole: Role.MSP_ADMIN,
        },
      });
      expect(auditRecordMock).not.toHaveBeenCalled();
    });

    it('con ?organizationId difiere lookup al snapshot transaccional', async () => {
      await expect(
        service.resolveInitialListScope(mspAdminAuth, clientAId),
      ).resolves.toEqual({
        kind: 'requires_msp_org_lookup',
        mspId,
        actorRole: Role.MSP_ADMIN,
        requestedOrganizationId: clientAId,
      });
      expect(auditRecordMock).not.toHaveBeenCalled();
    });

    it('en transacción consulta Organization con withDeleted: true y acepta propia MSP, CLIENT ACTIVE, SUSPENDED y eliminada lógicamente', async () => {
      const ownMsp = makeOrg({
        id: mspId,
        type: OrganizationType.MSP,
        mspId: null,
      });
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
      const deletedClient = makeOrg({
        id: '77777777-7777-4777-8777-777777777777',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId,
        deletedAt: new Date('2026-11-20T00:00:00.000Z'),
      });

      for (const org of [
        ownMsp,
        activeClient,
        suspendedClient,
        deletedClient,
      ]) {
        orgFindOneMock.mockResolvedValueOnce(org);

        await expect(
          service.resolveMspOrganizationInTransaction(
            mspAdminAuth,
            org.id,
            mockManager,
          ),
        ).resolves.toEqual({
          status: 'resolved',
          resolved: {
            kind: 'single_organization',
            mspId,
            organizationId: org.id,
            actorRole: Role.MSP_ADMIN,
          },
        });

        expect(orgFindOneMock).toHaveBeenLastCalledWith({
          where: { id: org.id },
          withDeleted: true,
        });
      }

      expect(auditRecordMock).not.toHaveBeenCalled();
    });

    it('en transacción distingue not_found de cross_tenant_denied sin invocar AuditService.record dentro de la tx', async () => {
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
          id: otherMspId,
          type: OrganizationType.MSP,
          mspId: null,
        }),
      );
      await expect(
        service.resolveMspOrganizationInTransaction(
          mspAdminAuth,
          otherMspId,
          mockManager,
        ),
      ).resolves.toEqual({
        status: 'cross_tenant_denied',
        attemptedOrganizationId: otherMspId,
      });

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

      expect(auditRecordMock).not.toHaveBeenCalled();
    });
  });

  describe('Sesión CLIENT (orgId !== mspId)', () => {
    const mspAdminInClientAuth: AuthContext = {
      userId,
      sessionId: 's2',
      familyId: 'f2',
      orgId: clientAId,
      mspId,
      role: Role.MSP_ADMIN,
      platformRole: null,
      sessionVersion: 0,
    };
    const clientAdminAuth: AuthContext = {
      ...mspAdminInClientAuth,
      role: Role.CLIENT_ADMIN,
    };

    it('acota a auth.orgId cuando no se envía ?organizationId o coincide con auth.orgId', async () => {
      for (const auth of [mspAdminInClientAuth, clientAdminAuth]) {
        await expect(
          service.resolveInitialListScope(auth, undefined),
        ).resolves.toEqual({
          kind: 'ready',
          resolved: {
            kind: 'single_organization',
            mspId,
            organizationId: clientAId,
            actorRole: auth.role,
          },
        });

        await expect(
          service.resolveInitialListScope(auth, clientAId),
        ).resolves.toEqual({
          kind: 'ready',
          resolved: {
            kind: 'single_organization',
            mspId,
            organizationId: clientAId,
            actorRole: auth.role,
          },
        });
      }
      expect(auditRecordMock).not.toHaveBeenCalled();
    });

    it('rechaza ?organizationId ajeno (incluido su mspId u otra CLIENT) con 404 y auth.cross_tenant_denied', async () => {
      for (const [auth, attemptedOrgId] of [
        [mspAdminInClientAuth, mspId],
        [mspAdminInClientAuth, clientBId],
        [clientAdminAuth, mspId],
        [clientAdminAuth, otherClientId],
      ] as const) {
        auditRecordMock.mockClear();

        await expect(
          service.resolveInitialListScope(auth, attemptedOrgId, {
            method: 'get',
            ipAddress: '10.1.1.1',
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
          ipAddress: '10.1.1.1',
          userAgent: 'vitest',
        });
      }
    });

    it('no propaga fallos de AuditService al registrar auth.cross_tenant_denied', async () => {
      auditRecordMock.mockRejectedValueOnce(new Error('db failure'));

      await expect(
        service.resolveInitialListScope(clientAdminAuth, mspId),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('isAuditLogInScope', () => {
    it('rechaza siempre registros con organizationId === null', () => {
      const mspScope = {
        isMspSession: true,
        mspId,
        orgId: mspId,
        actorRole: Role.MSP_ADMIN as const,
      };
      const clientScope = {
        isMspSession: false,
        mspId,
        orgId: clientAId,
        actorRole: Role.CLIENT_ADMIN as const,
      };

      const globalLog: Pick<AuditLog, 'organizationId' | 'organization'> = {
        organizationId: null,
        organization: null,
      };

      expect(service.isAuditLogInScope(mspScope, globalLog)).toBe(false);
      expect(service.isAuditLogInScope(clientScope, globalLog)).toBe(false);
    });

    it('evalúa correctamente pertenencia en sesión MSP (incluyendo CLIENT eliminada) y en sesión CLIENT', () => {
      const mspScope = {
        isMspSession: true,
        mspId,
        orgId: mspId,
        actorRole: Role.MSP_ADMIN as const,
      };
      const clientScope = {
        isMspSession: false,
        mspId,
        orgId: clientAId,
        actorRole: Role.CLIENT_ADMIN as const,
      };

      const deletedOwnClientOrg = makeOrg({
        id: clientAId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId,
        deletedAt: new Date('2026-11-25T00:00:00.000Z'),
      });
      const otherTenantOrg = makeOrg({
        id: otherClientId,
        type: OrganizationType.CLIENT,
        mspId: otherMspId,
      });

      expect(
        service.isAuditLogInScope(mspScope, {
          organizationId: clientAId,
          organization: deletedOwnClientOrg,
        }),
      ).toBe(true);
      expect(
        service.isAuditLogInScope(mspScope, {
          organizationId: otherClientId,
          organization: otherTenantOrg,
        }),
      ).toBe(false);
      expect(
        service.isAuditLogInScope(mspScope, {
          organizationId: clientAId,
          organization: null,
        }),
      ).toBe(false);

      expect(
        service.isAuditLogInScope(clientScope, {
          organizationId: clientAId,
          organization: deletedOwnClientOrg,
        }),
      ).toBe(true);
      expect(
        service.isAuditLogInScope(clientScope, {
          organizationId: mspId,
          organization: makeOrg({
            id: mspId,
            type: OrganizationType.MSP,
            mspId: null,
          }),
        }),
      ).toBe(false);
    });
  });
});
