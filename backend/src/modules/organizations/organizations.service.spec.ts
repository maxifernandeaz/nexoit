import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Repository } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import { AuditLog } from '../../database/entities/audit-log.entity.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Organization } from '../../database/entities/organization.entity.js';
import type { AuditService } from '../audit/audit.service.js';
import {
  ACCESS_DENIED_MESSAGE,
  escapeLikePattern,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from './organizations.constants.js';
import {
  OrganizationActor,
  OrganizationsService,
} from './organizations.service.js';

describe('OrganizationsService - Actor & Target Resolution', () => {
  let service: OrganizationsService;
  let findOneMock: ReturnType<typeof vi.fn>;
  let recordMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    findOneMock = vi.fn();
    recordMock = vi.fn().mockResolvedValue({} as AuditLog);

    const organizationRepository = {
      findOne: findOneMock,
    } as unknown as Repository<Organization>;

    const auditService = {
      record: recordMock,
    } as unknown as AuditService;

    service = new OrganizationsService(organizationRepository, auditService);
  });

  describe('deriveActor', () => {
    it('debe derivar modo PLATFORM para PLATFORM_ADMIN sin ámbito de tenant', () => {
      const authContext: AuthContext = {
        userId: 'admin-1',
        sessionId: 'session-1',
        familyId: 'family-1',
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
        sessionVersion: 1,
      };

      const actor = service.deriveActor(authContext);

      expect(actor).toEqual<OrganizationActor>({
        mode: 'PLATFORM',
        userId: 'admin-1',
      });
    });

    it('debe derivar modo MSP para MSP_ADMIN con su MSP activa seleccionada (orgId === mspId)', () => {
      const authContext: AuthContext = {
        userId: 'user-msp-1',
        sessionId: 'session-2',
        familyId: 'family-2',
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
        platformRole: null,
        sessionVersion: 1,
      };

      const actor = service.deriveActor(authContext);

      expect(actor).toEqual<OrganizationActor>({
        mode: 'MSP',
        userId: 'user-msp-1',
        mspId: 'msp-org-1',
      });
    });

    it('debe lanzar ForbiddenException (403) si MSP_ADMIN tiene contexto CLIENT activo (orgId !== mspId)', () => {
      const authContext: AuthContext = {
        userId: 'user-msp-1',
        sessionId: 'session-3',
        familyId: 'family-3',
        orgId: 'client-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
        platformRole: null,
        sessionVersion: 1,
      };

      expect(() => service.deriveActor(authContext)).toThrow(
        ForbiddenException,
      );
      try {
        service.deriveActor(authContext);
      } catch (err) {
        const error = err as ForbiddenException;
        expect(error.getStatus()).toBe(403);
        expect(error.getResponse()).toEqual({
          statusCode: 403,
          message: ACCESS_DENIED_MESSAGE,
        });
      }
    });

    it('debe lanzar ForbiddenException (403) para otros roles como MSP_TECHNICIAN, CLIENT_ADMIN y CLIENT_USER', () => {
      const otherRoles = [
        Role.MSP_TECHNICIAN,
        Role.CLIENT_ADMIN,
        Role.CLIENT_USER,
      ];

      for (const role of otherRoles) {
        const authContext: AuthContext = {
          userId: 'user-other',
          sessionId: 'session-4',
          familyId: 'family-4',
          orgId: 'org-1',
          mspId: 'org-1',
          role,
          platformRole: null,
          sessionVersion: 1,
        };

        expect(() => service.deriveActor(authContext)).toThrow(
          ForbiddenException,
        );
      }
    });

    it('debe lanzar ForbiddenException (403) si PLATFORM_ADMIN tiene organización seleccionada', () => {
      const authContext: AuthContext = {
        userId: 'admin-1',
        sessionId: 'session-1',
        familyId: 'family-1',
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
        sessionVersion: 1,
      };

      expect(() => service.deriveActor(authContext)).toThrow(
        ForbiddenException,
      );
    });

    it('debe lanzar ForbiddenException (403) si authContext no está definido', () => {
      expect(() => service.deriveActor(undefined)).toThrow(
        ForbiddenException,
      );
    });
  });

  describe('resolveTarget', () => {
    const platformActor: OrganizationActor = {
      mode: 'PLATFORM',
      userId: 'admin-user',
    };

    const mspActor: OrganizationActor = {
      mode: 'MSP',
      userId: 'msp-user',
      mspId: 'msp-1',
    };

    function mockOrg(partial: Partial<Organization>): Organization {
      return {
        id: 'target-id',
        name: 'Target Org',
        slug: 'target-org',
        type: OrganizationType.MSP,
        status: OrganizationStatus.ACTIVE,
        mspId: null,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...partial,
      } as Organization;
    }

    it('debe responder 404 sin auditoría cross-tenant si la organización no existe', async () => {
      findOneMock.mockResolvedValue(null);

      await expect(
        service.resolveTarget(platformActor, 'non-existent-id'),
      ).rejects.toThrow(NotFoundException);

      try {
        await service.resolveTarget(platformActor, 'non-existent-id');
      } catch (err) {
        const error = err as NotFoundException;
        expect(error.getStatus()).toBe(404);
        expect(error.getResponse()).toEqual({
          statusCode: 404,
          message: ORGANIZATION_NOT_FOUND_MESSAGE,
        });
      }

      expect(recordMock).not.toHaveBeenCalled();
    });

    it('debe responder 404 sin auditoría cross-tenant si la organización está eliminada lógicamente', async () => {
      findOneMock.mockResolvedValue(mockOrg({ deletedAt: new Date() }));

      await expect(
        service.resolveTarget(platformActor, 'deleted-id'),
      ).rejects.toThrow(NotFoundException);

      expect(recordMock).not.toHaveBeenCalled();
    });

    it('en modo PLATFORM: debe permitir acceso a una MSP no eliminada', async () => {
      const mspTarget = mockOrg({
        id: 'msp-1',
        type: OrganizationType.MSP,
        deletedAt: null,
      });
      findOneMock.mockResolvedValue(mspTarget);

      const result = await service.resolveTarget(platformActor, 'msp-1');

      expect(result).toBe(mspTarget);
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('en modo PLATFORM: debe responder 404 y auditar auth.cross_tenant_denied al intentar acceder a una CLIENT', async () => {
      const clientTarget = mockOrg({
        id: 'client-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-1',
        deletedAt: null,
      });
      findOneMock.mockResolvedValue(clientTarget);

      await expect(
        service.resolveTarget(platformActor, 'client-1', {
          ipAddress: '127.0.0.1',
          userAgent: 'TestAgent/1.0',
          method: 'GET',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(recordMock).toHaveBeenCalledWith({
        action: 'auth.cross_tenant_denied',
        entityType: 'Organization',
        entityId: 'client-1',
        actorUserId: 'admin-user',
        organizationId: null,
        metadata: {
          attemptedOrganizationId: 'client-1',
          method: 'GET',
          actorMode: 'PLATFORM',
        },
        ipAddress: '127.0.0.1',
        userAgent: 'TestAgent/1.0',
      });
    });

    it('en modo MSP: debe permitir acceso a su propia MSP activa', async () => {
      const ownMsp = mockOrg({
        id: 'msp-1',
        type: OrganizationType.MSP,
        deletedAt: null,
      });
      findOneMock.mockResolvedValue(ownMsp);

      const result = await service.resolveTarget(mspActor, 'msp-1');

      expect(result).toBe(ownMsp);
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('en modo MSP: debe responder 404 y auditar si intenta acceder a otra MSP', async () => {
      const otherMsp = mockOrg({
        id: 'msp-2',
        type: OrganizationType.MSP,
        deletedAt: null,
      });
      findOneMock.mockResolvedValue(otherMsp);

      await expect(
        service.resolveTarget(mspActor, 'msp-2', {
          ipAddress: '10.0.0.1',
          userAgent: 'AgentX',
          method: 'PATCH',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(recordMock).toHaveBeenCalledWith({
        action: 'auth.cross_tenant_denied',
        entityType: 'Organization',
        entityId: 'msp-2',
        actorUserId: 'msp-user',
        organizationId: null,
        metadata: {
          attemptedOrganizationId: 'msp-2',
          method: 'PATCH',
          actorMode: 'MSP',
        },
        ipAddress: '10.0.0.1',
        userAgent: 'AgentX',
      });
    });

    it('en modo MSP: debe permitir acceso a sus empresas CLIENT no eliminadas', async () => {
      const ownClient = mockOrg({
        id: 'client-10',
        type: OrganizationType.CLIENT,
        mspId: 'msp-1',
        deletedAt: null,
      });
      findOneMock.mockResolvedValue(ownClient);

      const result = await service.resolveTarget(mspActor, 'client-10');

      expect(result).toBe(ownClient);
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('en modo MSP: debe responder 404 y auditar si intenta acceder a CLIENT de otra MSP', async () => {
      const foreignClient = mockOrg({
        id: 'client-99',
        type: OrganizationType.CLIENT,
        mspId: 'other-msp-99',
        deletedAt: null,
      });
      findOneMock.mockResolvedValue(foreignClient);

      await expect(
        service.resolveTarget(mspActor, 'client-99', {
          ipAddress: '192.168.1.1',
          userAgent: 'ClientApp',
          method: 'DELETE',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(recordMock).toHaveBeenCalledWith({
        action: 'auth.cross_tenant_denied',
        entityType: 'Organization',
        entityId: 'client-99',
        actorUserId: 'msp-user',
        organizationId: null,
        metadata: {
          attemptedOrganizationId: 'client-99',
          method: 'DELETE',
          actorMode: 'MSP',
        },
        ipAddress: '192.168.1.1',
        userAgent: 'ClientApp',
      });
    });

    it('debe devolver la organización si está SUSPENDED siempre que esté en ámbito', async () => {
      const suspendedClient = mockOrg({
        id: 'client-suspended',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: 'msp-1',
        deletedAt: null,
      });
      findOneMock.mockResolvedValue(suspendedClient);

      const result = await service.resolveTarget(mspActor, 'client-suspended');

      expect(result).toBe(suspendedClient);
      expect(result.status).toBe(OrganizationStatus.SUSPENDED);
    });

    it('si falla la escritura de auditoría cross-tenant, debe seguir lanzando 404', async () => {
      const otherMsp = mockOrg({
        id: 'msp-2',
        type: OrganizationType.MSP,
        deletedAt: null,
      });
      findOneMock.mockResolvedValue(otherMsp);
      recordMock.mockRejectedValue(new Error('Audit DB fail'));

      await expect(
        service.resolveTarget(mspActor, 'msp-2'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('assertCanManageLifecycle', () => {
    it('debe lanzar ForbiddenException (403) si MSP_ADMIN intenta gestionar ciclo de vida de su propia MSP', () => {
      const mspActor: OrganizationActor = {
        mode: 'MSP',
        userId: 'user-1',
        mspId: 'msp-1',
      };
      const ownMsp = {
        id: 'msp-1',
        type: OrganizationType.MSP,
      } as Organization;

      expect(() =>
        service.assertCanManageLifecycle(mspActor, ownMsp),
      ).toThrow(ForbiddenException);

      try {
        service.assertCanManageLifecycle(mspActor, ownMsp);
      } catch (err) {
        const error = err as ForbiddenException;
        expect(error.getStatus()).toBe(403);
        expect(error.getResponse()).toEqual({
          statusCode: 403,
          message: ACCESS_DENIED_MESSAGE,
        });
      }
    });

    it('debe permitir a MSP_ADMIN gestionar ciclo de vida de una CLIENT', () => {
      const mspActor: OrganizationActor = {
        mode: 'MSP',
        userId: 'user-1',
        mspId: 'msp-1',
      };
      const client = {
        id: 'client-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-1',
      } as Organization;

      expect(() =>
        service.assertCanManageLifecycle(mspActor, client),
      ).not.toThrow();
    });

    it('debe permitir a PLATFORM_ADMIN gestionar ciclo de vida de una MSP', () => {
      const platformActor: OrganizationActor = {
        mode: 'PLATFORM',
        userId: 'admin-1',
      };
      const msp = {
        id: 'msp-1',
        type: OrganizationType.MSP,
      } as Organization;

      expect(() =>
        service.assertCanManageLifecycle(platformActor, msp),
      ).not.toThrow();
    });
  });

  describe('escapeLikePattern', () => {
    it('debe escapar correctamente backslash primero, y luego % y _', () => {
      expect(escapeLikePattern('simple')).toBe('simple');
      expect(escapeLikePattern('100%')).toBe('100\\%');
      expect(escapeLikePattern('user_name')).toBe('user\\_name');
      expect(escapeLikePattern('path\\to')).toBe('path\\\\to');
      expect(escapeLikePattern('50%_off\\done')).toBe('50\\%\\_off\\\\done');
    });
  });

  describe('toResponseDto', () => {
    it('debe mapear correctamente la entidad y serializar fechas ISO sin exponer deletedAt', () => {
      const now = new Date('2026-11-23T12:00:00.000Z');
      const org: Organization = {
        id: '123e4567-e89b-12d3-a456-426614174000',
        name: 'Acme Test',
        slug: 'acme-test',
        type: OrganizationType.MSP,
        status: OrganizationStatus.ACTIVE,
        mspId: null,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      } as Organization;

      const dto = service.toResponseDto(org);

      expect(dto).toEqual({
        id: '123e4567-e89b-12d3-a456-426614174000',
        name: 'Acme Test',
        slug: 'acme-test',
        type: OrganizationType.MSP,
        status: OrganizationStatus.ACTIVE,
        mspId: null,
        createdAt: '2026-11-23T12:00:00.000Z',
        updatedAt: '2026-11-23T12:00:00.000Z',
      });
      expect('deletedAt' in dto).toBe(false);
    });
  });
});
