import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Not, type DataSource, type EntityManager, type Repository } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import { deriveAdvisoryLockKey } from '../../common/utils/advisory-lock.util.js';
import { AuditLog } from '../../database/entities/audit-log.entity.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Asset } from '../../database/entities/asset.entity.js';
import { MaintenanceTask } from '../../database/entities/maintenance-task.entity.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { Ticket } from '../../database/entities/ticket.entity.js';
import type { AuditService } from '../audit/audit.service.js';
import type { SessionService } from '../auth/session.service.js';
import type { OrganizationSessionRevocationService } from './organization-session-revocation.service.js';
import {
  ACCESS_DENIED_MESSAGE,
  AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE,
  CANNOT_DELETE_HAS_ACTIVE_MEMBERSHIPS_MESSAGE,
  CANNOT_DELETE_HAS_ASSETS_MESSAGE,
  CANNOT_DELETE_HAS_CLIENTS_MESSAGE,
  CANNOT_DELETE_HAS_MAINTENANCE_TASKS_MESSAGE,
  CANNOT_DELETE_HAS_TICKETS_MESSAGE,
  escapeLikePattern,
  INVALID_SESSION_MESSAGE,
  NULL_FIELDS_NOT_ALLOWED_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  SLUG_ALREADY_IN_USE_MESSAGE,
} from './organizations.constants.js';
import {
  OrganizationActor,
  OrganizationsService,
} from './organizations.service.js';

describe('OrganizationsService - Actor & Target Resolution', () => {
  let service: OrganizationsService;
  let findOneMock: ReturnType<typeof vi.fn>;
  let recordMock: ReturnType<typeof vi.fn>;
  let findUserForSessionValidationMock: ReturnType<typeof vi.fn>;
  let resolveEffectiveContextMock: ReturnType<typeof vi.fn>;
  let transactionMock: ReturnType<typeof vi.fn>;
  let managerFindOneMock: ReturnType<typeof vi.fn>;
  let managerFindMock: ReturnType<typeof vi.fn>;
  let managerCreateMock: ReturnType<typeof vi.fn>;
  let managerSaveMock: ReturnType<typeof vi.fn>;
  let managerQueryMock: ReturnType<typeof vi.fn>;
  let membershipFindMock: ReturnType<typeof vi.fn>;
  let assetCountMock: ReturnType<typeof vi.fn>;
  let ticketCountMock: ReturnType<typeof vi.fn>;
  let maintenanceTaskCountMock: ReturnType<typeof vi.fn>;
  let revokeForSuspensionMock: ReturnType<typeof vi.fn>;
  let revokeActiveTenantTokensMock: ReturnType<typeof vi.fn>;
  let mockManager: EntityManager;

  beforeEach(() => {
    findOneMock = vi.fn();
    recordMock = vi.fn().mockResolvedValue({} as AuditLog);
    findUserForSessionValidationMock = vi.fn();
    resolveEffectiveContextMock = vi.fn();
    managerFindOneMock = vi.fn();
    managerFindMock = vi.fn().mockResolvedValue([]);
    managerCreateMock = vi.fn((data: Partial<Organization>) => ({
      id: 'new-org-id',
      createdAt: new Date('2026-11-24T00:00:00.000Z'),
      updatedAt: new Date('2026-11-24T00:00:00.000Z'),
      deletedAt: null,
      ...data,
    }));
    managerSaveMock = vi.fn(async (entity: Organization) => entity);
    managerQueryMock = vi.fn().mockResolvedValue([]);
    membershipFindMock = vi.fn().mockResolvedValue([]);
    assetCountMock = vi.fn().mockResolvedValue(0);
    ticketCountMock = vi.fn().mockResolvedValue(0);
    maintenanceTaskCountMock = vi.fn().mockResolvedValue(0);
    revokeForSuspensionMock = vi.fn().mockResolvedValue({
      revokedTenantSessions: 0,
      revokedPendingSessions: 0,
    });
    revokeActiveTenantTokensMock = vi.fn().mockResolvedValue(0);

    mockManager = {
      getRepository: vi.fn((entity: unknown) => {
        if (entity === Membership) {
          return { find: membershipFindMock };
        }
        if (entity === Asset) {
          return { count: assetCountMock };
        }
        if (entity === Ticket) {
          const qb = {
            where: vi.fn().mockReturnThis(),
            andWhere: vi.fn().mockReturnThis(),
            getCount: ticketCountMock,
          };
          return {
            createQueryBuilder: vi.fn(() => qb),
          };
        }
        if (entity === MaintenanceTask) {
          const qb = {
            where: vi.fn().mockReturnThis(),
            andWhere: vi.fn().mockReturnThis(),
            getCount: maintenanceTaskCountMock,
          };
          return {
            createQueryBuilder: vi.fn(() => qb),
          };
        }
        return {
          findOne: managerFindOneMock,
          find: managerFindMock,
          create: managerCreateMock,
          save: managerSaveMock,
        };
      }),
      query: managerQueryMock,
    } as unknown as EntityManager;

    transactionMock = vi.fn(
      async (
        _isolationLevel: string,
        callback: (manager: EntityManager) => Promise<unknown>,
      ) => await callback(mockManager),
    );

    const organizationRepository = {
      findOne: findOneMock,
    } as unknown as Repository<Organization>;

    const dataSource = {
      transaction: transactionMock,
    } as unknown as DataSource;

    const sessionService = {
      findUserForSessionValidation: findUserForSessionValidationMock,
      resolveEffectiveContext: resolveEffectiveContextMock,
    } as unknown as SessionService;

    const auditService = {
      record: recordMock,
    } as unknown as AuditService;

    const sessionRevocationService = {
      revokeForSuspension: revokeForSuspensionMock,
      revokeActiveTenantTokens: revokeActiveTenantTokensMock,
    } as unknown as OrganizationSessionRevocationService;

    service = new OrganizationsService(
      organizationRepository,
      dataSource,
      sessionService,
      auditService,
      sessionRevocationService,
    );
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

  describe('create', () => {
    const platformActor: OrganizationActor = {
      mode: 'PLATFORM',
      userId: 'admin-1',
    };

    const mspActor: OrganizationActor = {
      mode: 'MSP',
      userId: 'msp-admin-1',
      mspId: 'msp-org-1',
    };

    it('en modo PLATFORM: revalida actor, crea MSP sin advisory locks y audita atómicamente con manager', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 2,
        platformRole: Role.PLATFORM_ADMIN,
      });
      managerFindOneMock.mockResolvedValue(null);

      const result = await service.create(
        platformActor,
        { name: '  Acme Soporte  ', slug: '  ACME-Soporte  ' },
        2,
        { ipAddress: '127.0.0.1', userAgent: 'Vitest/1.0', method: 'POST' },
      );

      expect(findUserForSessionValidationMock).toHaveBeenCalledWith('admin-1');
      expect(transactionMock).toHaveBeenCalledWith(
        'READ COMMITTED',
        expect.any(Function),
      );
      expect(managerQueryMock).not.toHaveBeenCalled();
      expect(managerFindOneMock).toHaveBeenCalledWith({
        where: { slug: 'acme-soporte' },
        withDeleted: true,
      });
      expect(managerCreateMock).toHaveBeenCalledWith({
        name: 'Acme Soporte',
        slug: 'acme-soporte',
        type: OrganizationType.MSP,
        status: OrganizationStatus.ACTIVE,
        mspId: null,
      });
      expect(recordMock).toHaveBeenCalledWith(
        {
          action: 'organization.created',
          entityType: 'Organization',
          entityId: 'new-org-id',
          actorUserId: 'admin-1',
          organizationId: 'new-org-id',
          metadata: {
            type: OrganizationType.MSP,
            mspId: null,
          },
          ipAddress: '127.0.0.1',
          userAgent: 'Vitest/1.0',
        },
        mockManager,
      );
      expect(result.type).toBe(OrganizationType.MSP);
      expect(result.mspId).toBeNull();
      expect(result.status).toBe(OrganizationStatus.ACTIVE);
    });

    it('en modo PLATFORM: responde 401 y no abre transacción si sessionVersion o estado del usuario no es válido', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 99,
        platformRole: Role.PLATFORM_ADMIN,
      });

      await expect(
        service.create(
          platformActor,
          { name: 'Acme', slug: 'acme-test' },
          1,
        ),
      ).rejects.toThrow(UnauthorizedException);

      expect(transactionMock).not.toHaveBeenCalled();
    });

    it('en modo MSP: adquiere advisory lock org:<mspId>, revalida actor con manager, crea CLIENT y audita atómicamente', async () => {
      resolveEffectiveContextMock.mockResolvedValue({
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
      });
      managerFindOneMock.mockResolvedValue(null);

      const result = await service.create(
        mspActor,
        { name: 'Cliente Uno', slug: 'cliente-uno' },
        1,
        { ipAddress: '10.0.0.2', userAgent: 'Agent/2.0', method: 'POST' },
      );

      const expectedLockKey = deriveAdvisoryLockKey('org:msp-org-1').toString();
      expect(managerQueryMock).toHaveBeenCalledWith(
        'SELECT pg_advisory_xact_lock($1::bigint)',
        [expectedLockKey],
      );
      expect(resolveEffectiveContextMock).toHaveBeenCalledWith(
        'msp-admin-1',
        'msp-org-1',
        mockManager,
      );
      expect(managerCreateMock).toHaveBeenCalledWith({
        name: 'Cliente Uno',
        slug: 'cliente-uno',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId: 'msp-org-1',
      });
      expect(recordMock).toHaveBeenCalledWith(
        {
          action: 'organization.created',
          entityType: 'Organization',
          entityId: 'new-org-id',
          actorUserId: 'msp-admin-1',
          organizationId: 'new-org-id',
          metadata: {
            type: OrganizationType.CLIENT,
            mspId: 'msp-org-1',
          },
          ipAddress: '10.0.0.2',
          userAgent: 'Agent/2.0',
        },
        mockManager,
      );
      expect(result.type).toBe(OrganizationType.CLIENT);
      expect(result.mspId).toBe('msp-org-1');
    });

    it('en modo MSP: responde 401 si resolveEffectiveContext retorna null o rol distinto de MSP_ADMIN', async () => {
      resolveEffectiveContextMock.mockResolvedValue(null);

      await expect(
        service.create(
          mspActor,
          { name: 'Cliente Uno', slug: 'cliente-uno' },
          1,
        ),
      ).rejects.toThrow(UnauthorizedException);

      try {
        await service.create(
          mspActor,
          { name: 'Cliente Uno', slug: 'cliente-uno' },
          1,
        );
      } catch (err) {
        const error = err as UnauthorizedException;
        expect(error.getStatus()).toBe(401);
        expect(error.getResponse()).toEqual({
          statusCode: 401,
          message: INVALID_SESSION_MESSAGE,
        });
      }

      expect(managerSaveMock).not.toHaveBeenCalled();
    });

    it('responde 409 si el slug ya existe (incluso en organización eliminada)', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });
      managerFindOneMock.mockResolvedValue({
        id: 'existing-id',
        slug: 'acme-dup',
        deletedAt: new Date(),
      } as Organization);

      await expect(
        service.create(
          platformActor,
          { name: 'Acme Dup', slug: 'acme-dup' },
          1,
        ),
      ).rejects.toThrow(ConflictException);

      try {
        await service.create(
          platformActor,
          { name: 'Acme Dup', slug: 'acme-dup' },
          1,
        );
      } catch (err) {
        const error = err as ConflictException;
        expect(error.getStatus()).toBe(409);
        expect(error.getResponse()).toEqual({
          statusCode: 409,
          message: SLUG_ALREADY_IN_USE_MESSAGE,
        });
      }

      expect(recordMock).not.toHaveBeenCalled();
    });

    it('mapea error PostgreSQL 23505 de unicidad de slug a ConflictException (409)', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });
      managerFindOneMock.mockResolvedValue(null);
      managerSaveMock.mockRejectedValue({
        driverError: {
          code: '23505',
          detail: 'Key (slug)=(acme-race) already exists.',
        },
      });

      await expect(
        service.create(
          platformActor,
          { name: 'Acme Race', slug: 'acme-race' },
          1,
        ),
      ).rejects.toThrow(ConflictException);

      expect(recordMock).not.toHaveBeenCalled();
    });

    it('revalida y normaliza name y slug en el servicio rechazando valores inválidos con 400', async () => {
      await expect(
        service.create(
          platformActor,
          { name: 'A\nB', slug: 'valid-slug' },
          1,
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.create(
          platformActor,
          { name: 'Valid Name', slug: '--invalid--' },
          1,
        ),
      ).rejects.toThrow(BadRequestException);

      expect(transactionMock).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    const platformActor: OrganizationActor = {
      mode: 'PLATFORM',
      userId: 'admin-1',
    };

    const mspActor: OrganizationActor = {
      mode: 'MSP',
      userId: 'msp-admin-1',
      mspId: 'msp-org-1',
    };

    function makeOrg(partial: Partial<Organization>): Organization {
      return {
        id: 'org-target-1',
        name: 'Acme Soporte',
        slug: 'acme-soporte',
        type: OrganizationType.MSP,
        status: OrganizationStatus.ACTIVE,
        mspId: null,
        deletedAt: null,
        createdAt: new Date('2026-11-23T12:00:00.000Z'),
        updatedAt: new Date('2026-11-23T12:00:00.000Z'),
        ...partial,
      } as Organization;
    }

    it('rechaza body vacío {} con BadRequestException (400)', async () => {
      await expect(
        service.update(platformActor, 'org-target-1', {}, 1),
      ).rejects.toThrow(BadRequestException);

      try {
        await service.update(platformActor, 'org-target-1', {}, 1);
      } catch (err) {
        const error = err as BadRequestException;
        expect(error.getStatus()).toBe(400);
        expect(error.getResponse()).toEqual({
          statusCode: 400,
          message: AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE,
        });
      }

      expect(transactionMock).not.toHaveBeenCalled();
    });

    it('rechaza name: null o slug: null explícitamente con BadRequestException (400)', async () => {
      await expect(
        service.update(
          platformActor,
          'org-target-1',
          { name: null as unknown as string },
          1,
        ),
      ).rejects.toThrow(BadRequestException);

      try {
        await service.update(
          platformActor,
          'org-target-1',
          { slug: null as unknown as string },
          1,
        );
      } catch (err) {
        const error = err as BadRequestException;
        expect(error.getStatus()).toBe(400);
        expect(error.getResponse()).toEqual({
          statusCode: 400,
          message: NULL_FIELDS_NOT_ALLOWED_MESSAGE,
        });
      }

      expect(transactionMock).not.toHaveBeenCalled();
    });

    it('en modo PLATFORM: revalida actor, adquiere lock org:<targetId>, actualiza ambos campos y audita organization.updated', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const target = makeOrg({
        id: 'org-target-1',
        name: 'Acme Soporte',
        slug: 'acme-soporte',
        type: OrganizationType.MSP,
      });

      managerFindOneMock
        .mockResolvedValueOnce(target) // resolveTarget
        .mockResolvedValueOnce(null); // slug uniqueness check

      const result = await service.update(
        platformActor,
        'org-target-1',
        { name: '  Acme Soporte Sur  ', slug: '  ACME-Soporte-Sur  ' },
        1,
        { ipAddress: '127.0.0.1', userAgent: 'Vitest/1.0', method: 'PATCH' },
      );

      expect(findUserForSessionValidationMock).toHaveBeenCalledWith('admin-1');
      const expectedLockKey =
        deriveAdvisoryLockKey('org:org-target-1').toString();
      expect(managerQueryMock).toHaveBeenCalledWith(
        'SELECT pg_advisory_xact_lock($1::bigint)',
        [expectedLockKey],
      );
      expect(managerFindOneMock).toHaveBeenNthCalledWith(2, {
        where: {
          slug: 'acme-soporte-sur',
          id: Not('org-target-1'),
        },
        withDeleted: true,
      });
      expect(managerSaveMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'org-target-1',
          name: 'Acme Soporte Sur',
          slug: 'acme-soporte-sur',
        }),
      );
      expect(recordMock).toHaveBeenCalledWith(
        {
          action: 'organization.updated',
          entityType: 'Organization',
          entityId: 'org-target-1',
          actorUserId: 'admin-1',
          organizationId: 'org-target-1',
          metadata: {
            changedFields: ['name', 'slug'],
            previousName: 'Acme Soporte',
            previousSlug: 'acme-soporte',
          },
          ipAddress: '127.0.0.1',
          userAgent: 'Vitest/1.0',
        },
        mockManager,
      );
      expect(result.name).toBe('Acme Soporte Sur');
      expect(result.slug).toBe('acme-soporte-sur');
    });

    it('en modo MSP: adquiere locks org:<mspId> y org:<clientId>, revalida con manager y permite editar CLIENT SUSPENDED', async () => {
      resolveEffectiveContextMock.mockResolvedValue({
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
      });

      const suspendedClient = makeOrg({
        id: 'client-1',
        name: 'Cliente Viejo',
        slug: 'cliente-viejo',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: 'msp-org-1',
      });

      managerFindOneMock.mockResolvedValueOnce(suspendedClient);

      const result = await service.update(
        mspActor,
        'client-1',
        { name: 'Cliente Nuevo' },
        1,
        { ipAddress: '10.0.0.1', userAgent: 'Agent/1.0', method: 'PATCH' },
      );

      expect(managerQueryMock).toHaveBeenCalledTimes(2);
      expect(resolveEffectiveContextMock).toHaveBeenCalledWith(
        'msp-admin-1',
        'msp-org-1',
        mockManager,
      );
      expect(recordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'organization.updated',
          metadata: {
            changedFields: ['name'],
            previousName: 'Cliente Viejo',
            previousSlug: 'cliente-viejo',
          },
        }),
        mockManager,
      );
      expect(result.name).toBe('Cliente Nuevo');
      expect(result.status).toBe(OrganizationStatus.SUSPENDED);
    });

    it('no-op: si el valor enviado es idéntico al actual, no guarda ni audita', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const target = makeOrg({
        id: 'org-target-1',
        name: 'Acme Soporte',
        slug: 'acme-soporte',
      });

      managerFindOneMock.mockResolvedValueOnce(target);

      const result = await service.update(
        platformActor,
        'org-target-1',
        { name: '  Acme Soporte  ', slug: 'ACME-SOPORTE' },
        1,
      );

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
      expect(result.name).toBe('Acme Soporte');
      expect(result.slug).toBe('acme-soporte');
    });

    it('responde 409 si el nuevo slug ya pertenece a otra organización (incluso eliminada)', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const target = makeOrg({
        id: 'org-target-1',
        name: 'Acme Soporte',
        slug: 'acme-soporte',
      });

      managerFindOneMock
        .mockResolvedValueOnce(target)
        .mockResolvedValueOnce(makeOrg({ id: 'other-org', slug: 'slug-ocupado', deletedAt: new Date() }));

      await expect(
        service.update(
          platformActor,
          'org-target-1',
          { slug: 'slug-ocupado' },
          1,
        ),
      ).rejects.toThrow(ConflictException);

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('mapea error PostgreSQL 23505 en save a ConflictException (409)', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const target = makeOrg({
        id: 'org-target-1',
        name: 'Acme Soporte',
        slug: 'acme-soporte',
      });

      managerFindOneMock
        .mockResolvedValueOnce(target)
        .mockResolvedValueOnce(null);
      managerSaveMock.mockRejectedValue({
        driverError: {
          code: '23505',
          detail: 'Key (slug)=(slug-race) already exists.',
        },
      });

      await expect(
        service.update(
          platformActor,
          'org-target-1',
          { slug: 'slug-race' },
          1,
        ),
      ).rejects.toThrow(ConflictException);

      expect(recordMock).not.toHaveBeenCalled();
    });
  });

  describe('suspend (CLIENT)', () => {
    const mspActor: OrganizationActor = {
      mode: 'MSP',
      userId: 'msp-admin-1',
      mspId: 'msp-org-1',
    };

    function makeClient(partial: Partial<Organization> = {}): Organization {
      return {
        id: 'client-1',
        name: 'Cliente Uno',
        slug: 'cliente-uno',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId: 'msp-org-1',
        deletedAt: null,
        createdAt: new Date('2026-11-23T12:00:00.000Z'),
        updatedAt: new Date('2026-11-23T12:00:00.000Z'),
        ...partial,
      } as Organization;
    }

    it('MSP_ADMIN suspende CLIENT activa: adquiere locks ordenados (org:<mspId>, org:<clientId>, user:<userId>), revoca sesiones y audita', async () => {
      membershipFindMock
        .mockResolvedValueOnce([{ userId: 'user-a' }]) // lectura inicial
        .mockResolvedValueOnce([{ userId: 'user-a' }]); // relectura bajo locks

      resolveEffectiveContextMock.mockResolvedValue({
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
      });

      const activeClient = makeClient({ status: OrganizationStatus.ACTIVE });
      managerFindOneMock.mockResolvedValueOnce(activeClient);
      revokeForSuspensionMock.mockResolvedValueOnce({
        revokedTenantSessions: 2,
        revokedPendingSessions: 1,
      });

      const result = await service.suspend(mspActor, 'client-1', 1, {
        ipAddress: '10.0.0.5',
        userAgent: 'Vitest/1.0',
        method: 'POST',
      });

      expect(managerQueryMock).toHaveBeenCalledTimes(3);
      expect(resolveEffectiveContextMock).toHaveBeenCalledWith(
        'msp-admin-1',
        'msp-org-1',
        mockManager,
      );
      expect(managerSaveMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'client-1',
          status: OrganizationStatus.SUSPENDED,
        }),
      );
      expect(revokeForSuspensionMock).toHaveBeenCalledWith(
        mockManager,
        ['client-1'],
        ['user-a'],
      );
      expect(recordMock).toHaveBeenCalledWith(
        {
          action: 'organization.suspended',
          entityType: 'Organization',
          entityId: 'client-1',
          actorUserId: 'msp-admin-1',
          organizationId: 'client-1',
          metadata: {
            previousStatus: OrganizationStatus.ACTIVE,
            affectedClients: 0,
            revokedTenantSessions: 2,
            revokedPendingSessions: 1,
          },
          ipAddress: '10.0.0.5',
          userAgent: 'Vitest/1.0',
        },
        mockManager,
      );
      expect(result.status).toBe(OrganizationStatus.SUSPENDED);
    });

    it('idempotencia: si la CLIENT ya está SUSPENDED, retorna 200 sin guardar, sin revocar y sin auditar', async () => {
      membershipFindMock.mockResolvedValue([]);
      resolveEffectiveContextMock.mockResolvedValue({
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
      });

      const suspendedClient = makeClient({
        status: OrganizationStatus.SUSPENDED,
      });
      managerFindOneMock.mockResolvedValueOnce(suspendedClient);

      const result = await service.suspend(mspActor, 'client-1', 1);

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(revokeForSuspensionMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
      expect(result.status).toBe(OrganizationStatus.SUSPENDED);
    });

    it('MSP_ADMIN intentando suspender su propia MSP recibe ForbiddenException (403)', async () => {
      membershipFindMock.mockResolvedValue([]);
      resolveEffectiveContextMock.mockResolvedValue({
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
      });

      const ownMsp = makeClient({
        id: 'msp-org-1',
        type: OrganizationType.MSP,
        mspId: null,
      });
      managerFindOneMock.mockResolvedValueOnce(ownMsp);

      await expect(
        service.suspend(mspActor, 'msp-org-1', 1),
      ).rejects.toThrow(ForbiddenException);

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('reintenta con LockSetChangedError si aparece un usuario con membership activa en la relectura bajo locks', async () => {
      membershipFindMock
        .mockResolvedValueOnce([]) // intento 1: lectura inicial
        .mockResolvedValueOnce([{ userId: 'new-user-1' }]) // intento 1: relectura -> LockSetChangedError
        .mockResolvedValueOnce([{ userId: 'new-user-1' }]) // intento 2: lectura inicial
        .mockResolvedValueOnce([{ userId: 'new-user-1' }]); // intento 2: relectura ok

      resolveEffectiveContextMock.mockResolvedValue({
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
      });

      managerFindOneMock
        .mockResolvedValueOnce(makeClient({ status: OrganizationStatus.ACTIVE }))
        .mockResolvedValueOnce(makeClient({ status: OrganizationStatus.ACTIVE }));

      const result = await service.suspend(mspActor, 'client-1', 1);

      expect(transactionMock).toHaveBeenCalledTimes(2);
      expect(result.status).toBe(OrganizationStatus.SUSPENDED);
    });
  });

  describe('suspend (MSP)', () => {
    const platformActor: OrganizationActor = {
      mode: 'PLATFORM',
      userId: 'admin-1',
    };

    function makeMsp(partial: Partial<Organization> = {}): Organization {
      return {
        id: 'msp-1',
        name: 'MSP Principal',
        slug: 'msp-principal',
        type: OrganizationType.MSP,
        status: OrganizationStatus.ACTIVE,
        mspId: null,
        deletedAt: null,
        createdAt: new Date('2026-11-23T12:00:00.000Z'),
        updatedAt: new Date('2026-11-23T12:00:00.000Z'),
        ...partial,
      } as Organization;
    }

    it('PLATFORM_ADMIN suspende MSP con CLIENTs (incluidas eliminadas): adquiere locks dinámicos, revoca sesiones y audita affectedClients', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const clients = [{ id: 'client-active' }, { id: 'client-deleted' }];
      managerFindMock
        .mockResolvedValueOnce(clients) // lectura inicial de CLIENTs
        .mockResolvedValueOnce(clients); // relectura bajo locks

      membershipFindMock
        .mockResolvedValueOnce([{ userId: 'user-1' }, { userId: 'user-2' }]) // inicial
        .mockResolvedValueOnce([{ userId: 'user-1' }, { userId: 'user-2' }]); // relectura

      managerFindOneMock.mockResolvedValueOnce(makeMsp());
      revokeForSuspensionMock.mockResolvedValueOnce({
        revokedTenantSessions: 4,
        revokedPendingSessions: 1,
      });

      const result = await service.suspend(platformActor, 'msp-1', 1, {
        ipAddress: '127.0.0.1',
        userAgent: 'Vitest/1.0',
        method: 'POST',
      });

      // 3 orgs (msp-1, client-active, client-deleted) + 2 users (user-1, user-2) = 5 locks
      expect(managerQueryMock).toHaveBeenCalledTimes(5);
      expect(revokeForSuspensionMock).toHaveBeenCalledWith(
        mockManager,
        ['msp-1', 'client-active', 'client-deleted'],
        ['user-1', 'user-2'],
      );
      expect(recordMock).toHaveBeenCalledWith(
        {
          action: 'organization.suspended',
          entityType: 'Organization',
          entityId: 'msp-1',
          actorUserId: 'admin-1',
          organizationId: 'msp-1',
          metadata: {
            previousStatus: OrganizationStatus.ACTIVE,
            affectedClients: 2,
            revokedTenantSessions: 4,
            revokedPendingSessions: 1,
          },
          ipAddress: '127.0.0.1',
          userAgent: 'Vitest/1.0',
        },
        mockManager,
      );
      expect(result.status).toBe(OrganizationStatus.SUSPENDED);
    });

    it('comparación estricta de locks dinámicos: reintenta con LockSetChangedError si cambia una clave aunque la cantidad sea igual ({A,B} vs {A,C})', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      // Intento 1: inicial tiene client-B, relectura tiene client-C (misma cantidad: 2 orgs, pero client-C no fue bloqueada)
      managerFindMock
        .mockResolvedValueOnce([{ id: 'client-B' }])
        .mockResolvedValueOnce([{ id: 'client-C' }])
        // Intento 2: consistente
        .mockResolvedValueOnce([{ id: 'client-C' }])
        .mockResolvedValueOnce([{ id: 'client-C' }]);

      membershipFindMock.mockResolvedValue([]);

      managerFindOneMock
        .mockResolvedValueOnce(makeMsp())
        .mockResolvedValueOnce(makeMsp());

      const result = await service.suspend(platformActor, 'msp-1', 1);

      expect(transactionMock).toHaveBeenCalledTimes(2);
      expect(result.status).toBe(OrganizationStatus.SUSPENDED);
    });

    it('si los 3 intentos fallan por LockSetChangedError, responde 503 ServiceUnavailableException', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      managerFindMock
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 'client-new-1' }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 'client-new-2' }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 'client-new-3' }]);

      membershipFindMock.mockResolvedValue([]);
      managerFindOneMock.mockResolvedValue(makeMsp());

      await expect(
        service.suspend(platformActor, 'msp-1', 1),
      ).rejects.toThrow(ServiceUnavailableException);

      expect(transactionMock).toHaveBeenCalledTimes(3);
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('idempotencia MSP: si ya está SUSPENDED retorna 200 sin guardar, sin revocar y sin auditar', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      managerFindMock.mockResolvedValue([]);
      membershipFindMock.mockResolvedValue([]);
      managerFindOneMock.mockResolvedValueOnce(
        makeMsp({ status: OrganizationStatus.SUSPENDED }),
      );

      const result = await service.suspend(platformActor, 'msp-1', 1);

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(revokeForSuspensionMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
      expect(result.status).toBe(OrganizationStatus.SUSPENDED);
    });
  });

  describe('reactivate', () => {
    const platformActor: OrganizationActor = {
      mode: 'PLATFORM',
      userId: 'admin-1',
    };

    const mspActor: OrganizationActor = {
      mode: 'MSP',
      userId: 'msp-admin-1',
      mspId: 'msp-org-1',
    };

    function makeOrg(partial: Partial<Organization> = {}): Organization {
      return {
        id: 'org-1',
        name: 'Org Test',
        slug: 'org-test',
        type: OrganizationType.MSP,
        status: OrganizationStatus.SUSPENDED,
        mspId: null,
        deletedAt: null,
        createdAt: new Date('2026-11-23T12:00:00.000Z'),
        updatedAt: new Date('2026-11-23T12:00:00.000Z'),
        ...partial,
      } as Organization;
    }

    it('PLATFORM_ADMIN reactiva MSP suspendida: adquiere lock org:<targetId>, cambia a ACTIVE, no revoca sesiones y audita organization.reactivated', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const suspendedMsp = makeOrg({
        id: 'msp-1',
        type: OrganizationType.MSP,
        status: OrganizationStatus.SUSPENDED,
      });
      managerFindOneMock.mockResolvedValueOnce(suspendedMsp);

      const result = await service.reactivate(platformActor, 'msp-1', 1, {
        ipAddress: '127.0.0.1',
        userAgent: 'Vitest/1.0',
        method: 'POST',
      });

      const expectedLockKey = deriveAdvisoryLockKey('org:msp-1').toString();
      expect(managerQueryMock).toHaveBeenCalledWith(
        'SELECT pg_advisory_xact_lock($1::bigint)',
        [expectedLockKey],
      );
      expect(managerSaveMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'msp-1',
          status: OrganizationStatus.ACTIVE,
        }),
      );
      expect(revokeForSuspensionMock).not.toHaveBeenCalled();
      expect(recordMock).toHaveBeenCalledWith(
        {
          action: 'organization.reactivated',
          entityType: 'Organization',
          entityId: 'msp-1',
          actorUserId: 'admin-1',
          organizationId: 'msp-1',
          metadata: {
            previousStatus: OrganizationStatus.SUSPENDED,
          },
          ipAddress: '127.0.0.1',
          userAgent: 'Vitest/1.0',
        },
        mockManager,
      );
      expect(result.status).toBe(OrganizationStatus.ACTIVE);
    });

    it('MSP_ADMIN reactiva CLIENT suspendida: adquiere locks org:<mspId> y org:<clientId>, revalida con manager y audita', async () => {
      resolveEffectiveContextMock.mockResolvedValue({
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
      });

      const suspendedClient = makeOrg({
        id: 'client-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-org-1',
        status: OrganizationStatus.SUSPENDED,
      });
      managerFindOneMock.mockResolvedValueOnce(suspendedClient);

      const result = await service.reactivate(mspActor, 'client-1', 1);

      expect(managerQueryMock).toHaveBeenCalledTimes(2);
      expect(resolveEffectiveContextMock).toHaveBeenCalledWith(
        'msp-admin-1',
        'msp-org-1',
        mockManager,
      );
      expect(recordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'organization.reactivated',
          entityId: 'client-1',
          metadata: { previousStatus: OrganizationStatus.SUSPENDED },
        }),
        mockManager,
      );
      expect(result.status).toBe(OrganizationStatus.ACTIVE);
    });

    it('MSP_ADMIN responde 401 si la MSP propietaria dejó de ser válida al revalidar contexto', async () => {
      resolveEffectiveContextMock.mockResolvedValue(null);

      await expect(
        service.reactivate(mspActor, 'client-1', 1),
      ).rejects.toThrow(UnauthorizedException);

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('MSP_ADMIN intentando reactivar su propia MSP recibe 403 ForbiddenException', async () => {
      resolveEffectiveContextMock.mockResolvedValue({
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
      });

      managerFindOneMock.mockResolvedValueOnce(
        makeOrg({
          id: 'msp-org-1',
          type: OrganizationType.MSP,
          status: OrganizationStatus.ACTIVE,
        }),
      );

      await expect(
        service.reactivate(mspActor, 'msp-org-1', 1),
      ).rejects.toThrow(ForbiddenException);

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('idempotencia: si ya está ACTIVE retorna 200 sin guardar y sin auditar', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      managerFindOneMock.mockResolvedValueOnce(
        makeOrg({ id: 'msp-1', status: OrganizationStatus.ACTIVE }),
      );

      const result = await service.reactivate(platformActor, 'msp-1', 1);

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
      expect(result.status).toBe(OrganizationStatus.ACTIVE);
    });
  });

  describe('remove', () => {
    const platformActor: OrganizationActor = {
      mode: 'PLATFORM',
      userId: 'admin-1',
    };
    const mspActor: OrganizationActor = {
      mode: 'MSP',
      userId: 'msp-admin-1',
      mspId: 'msp-org-1',
    };

    const makeOrg = (overrides: Partial<Organization> = {}): Organization =>
      ({
        id: 'org-1',
        name: 'Org Test',
        slug: 'org-test',
        type: OrganizationType.MSP,
        status: OrganizationStatus.ACTIVE,
        mspId: null,
        createdAt: new Date('2026-11-24T00:00:00.000Z'),
        updatedAt: new Date('2026-11-24T00:00:00.000Z'),
        deletedAt: null,
        ...overrides,
      }) as Organization;

    it('PLATFORM_ADMIN elimina MSP sin CLIENTs activas ni memberships, incluyendo CLIENT eliminadas en locks y revocación', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const deletedClient = makeOrg({
        id: 'client-deleted-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-1',
        deletedAt: new Date('2026-11-20T00:00:00.000Z'),
      });
      const targetMsp = makeOrg({
        id: 'msp-1',
        type: OrganizationType.MSP,
        status: OrganizationStatus.SUSPENDED,
      });

      managerFindMock
        .mockResolvedValueOnce([deletedClient])
        .mockResolvedValueOnce([deletedClient]);
      managerFindOneMock.mockResolvedValueOnce(targetMsp);
      membershipFindMock.mockResolvedValueOnce([]);

      await service.remove(platformActor, 'msp-1', 1);

      expect(managerQueryMock).toHaveBeenCalledTimes(2);
      expect(managerSaveMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'msp-1',
          deletedAt: expect.any(Date),
        }),
      );
      expect(revokeActiveTenantTokensMock).toHaveBeenCalledWith(mockManager, [
        'msp-1',
        'client-deleted-1',
      ]);
      expect(recordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'organization.deleted',
          entityId: 'msp-1',
          organizationId: 'msp-1',
          metadata: { previousStatus: OrganizationStatus.SUSPENDED },
        }),
        mockManager,
      );
    });

    it('PLATFORM_ADMIN reintenta la transacción cuando aparece una nueva CLIENT tras adquirir locks (LockSetChangedError)', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const newClient = makeOrg({
        id: 'client-new-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-1',
        deletedAt: new Date('2026-11-24T00:00:00.000Z'),
      });
      const targetMsp = makeOrg({
        id: 'msp-1',
        type: OrganizationType.MSP,
      });

      // Primer intento: inicial [], relectura [newClient] -> LockSetChangedError
      // Segundo intento: inicial [newClient], relectura [newClient] -> OK
      managerFindMock
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([newClient])
        .mockResolvedValueOnce([newClient])
        .mockResolvedValueOnce([newClient]);
      managerFindOneMock
        .mockResolvedValueOnce(targetMsp)
        .mockResolvedValueOnce(makeOrg({ id: 'msp-1', type: OrganizationType.MSP }));
      membershipFindMock.mockResolvedValueOnce([]);

      await service.remove(platformActor, 'msp-1', 1);

      expect(transactionMock).toHaveBeenCalledTimes(2);
      expect(revokeActiveTenantTokensMock).toHaveBeenCalledWith(mockManager, [
        'msp-1',
        'client-new-1',
      ]);
    });

    it('PLATFORM_ADMIN responde 409 con mensaje de empresas cliente si la MSP tiene CLIENTs no eliminadas (prevalece sobre memberships)', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const activeClient = makeOrg({
        id: 'client-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-1',
        deletedAt: null,
      });
      const targetMsp = makeOrg({ id: 'msp-1', type: OrganizationType.MSP });

      managerFindMock
        .mockResolvedValueOnce([activeClient])
        .mockResolvedValueOnce([activeClient]);
      managerFindOneMock.mockResolvedValueOnce(targetMsp);
      membershipFindMock.mockResolvedValueOnce([{ userId: 'user-1' }]);

      await expect(
        service.remove(platformActor, 'msp-1', 1),
      ).rejects.toMatchObject({
        response: {
          statusCode: 409,
          message: CANNOT_DELETE_HAS_CLIENTS_MESSAGE,
        },
      });

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(revokeActiveTenantTokensMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('PLATFORM_ADMIN responde 409 con mensaje de memberships activas si solo tiene CLIENT eliminadas pero hay memberships activas', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const deletedClient = makeOrg({
        id: 'client-del-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-1',
        deletedAt: new Date('2026-11-20T00:00:00.000Z'),
      });
      const targetMsp = makeOrg({ id: 'msp-1', type: OrganizationType.MSP });

      managerFindMock
        .mockResolvedValueOnce([deletedClient])
        .mockResolvedValueOnce([deletedClient]);
      managerFindOneMock.mockResolvedValueOnce(targetMsp);
      membershipFindMock.mockResolvedValueOnce([{ userId: 'user-1' }]);

      await expect(
        service.remove(platformActor, 'msp-1', 1),
      ).rejects.toMatchObject({
        response: {
          statusCode: 409,
          message: CANNOT_DELETE_HAS_ACTIVE_MEMBERSHIPS_MESSAGE,
        },
      });

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(revokeActiveTenantTokensMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('MSP_ADMIN elimina CLIENT sin memberships activas, revoca tokens de la CLIENT y audita', async () => {
      resolveEffectiveContextMock.mockResolvedValue({
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
      });

      const targetClient = makeOrg({
        id: 'client-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-org-1',
        status: OrganizationStatus.ACTIVE,
      });
      managerFindOneMock.mockResolvedValueOnce(targetClient);
      membershipFindMock.mockResolvedValueOnce([]);

      await service.remove(mspActor, 'client-1', 1);

      expect(managerSaveMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'client-1',
          deletedAt: expect.any(Date),
        }),
      );
      expect(revokeActiveTenantTokensMock).toHaveBeenCalledWith(mockManager, [
        'client-1',
      ]);
      expect(recordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'organization.deleted',
          entityId: 'client-1',
          organizationId: 'client-1',
          metadata: { previousStatus: OrganizationStatus.ACTIVE },
        }),
        mockManager,
      );
    });

    it('MSP_ADMIN responde 409 al intentar eliminar CLIENT con memberships activas', async () => {
      resolveEffectiveContextMock.mockResolvedValue({
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
      });

      const targetClient = makeOrg({
        id: 'client-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-org-1',
      });
      managerFindOneMock.mockResolvedValueOnce(targetClient);
      membershipFindMock.mockResolvedValueOnce([{ userId: 'user-2' }]);

      await expect(
        service.remove(mspActor, 'client-1', 1),
      ).rejects.toMatchObject({
        response: {
          statusCode: 409,
          message: CANNOT_DELETE_HAS_ACTIVE_MEMBERSHIPS_MESSAGE,
        },
      });

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(revokeActiveTenantTokensMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('PLATFORM_ADMIN responde 409 si la MSP o sus CLIENT eliminadas conservan activos de inventario no eliminados', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const deletedClient = makeOrg({
        id: 'client-del-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-1',
        deletedAt: new Date('2026-11-20T00:00:00.000Z'),
      });
      const targetMsp = makeOrg({ id: 'msp-1', type: OrganizationType.MSP });

      managerFindMock
        .mockResolvedValueOnce([deletedClient])
        .mockResolvedValueOnce([deletedClient]);
      managerFindOneMock.mockResolvedValueOnce(targetMsp);
      membershipFindMock.mockResolvedValueOnce([]);
      assetCountMock.mockResolvedValueOnce(1);

      await expect(
        service.remove(platformActor, 'msp-1', 1),
      ).rejects.toMatchObject({
        response: {
          statusCode: 409,
          message: CANNOT_DELETE_HAS_ASSETS_MESSAGE,
        },
      });

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(revokeActiveTenantTokensMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('MSP_ADMIN responde 409 al intentar eliminar CLIENT con activos de inventario no eliminados', async () => {
      resolveEffectiveContextMock.mockResolvedValue({
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
      });

      const targetClient = makeOrg({
        id: 'client-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-org-1',
      });
      managerFindOneMock.mockResolvedValueOnce(targetClient);
      membershipFindMock.mockResolvedValueOnce([]);
      assetCountMock.mockResolvedValueOnce(2);

      await expect(
        service.remove(mspActor, 'client-1', 1),
      ).rejects.toMatchObject({
        response: {
          statusCode: 409,
          message: CANNOT_DELETE_HAS_ASSETS_MESSAGE,
        },
      });

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(revokeActiveTenantTokensMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('PLATFORM_ADMIN responde 409 si la MSP o sus CLIENT eliminadas conservan tickets no eliminados', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const deletedClient = makeOrg({
        id: 'client-del-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-1',
        deletedAt: new Date('2026-11-20T00:00:00.000Z'),
      });
      const targetMsp = makeOrg({ id: 'msp-1', type: OrganizationType.MSP });

      managerFindMock
        .mockResolvedValueOnce([deletedClient])
        .mockResolvedValueOnce([deletedClient]);
      managerFindOneMock.mockResolvedValueOnce(targetMsp);
      membershipFindMock.mockResolvedValueOnce([]);
      assetCountMock.mockResolvedValueOnce(0);
      ticketCountMock.mockResolvedValueOnce(1);

      await expect(
        service.remove(platformActor, 'msp-1', 1),
      ).rejects.toMatchObject({
        response: {
          statusCode: 409,
          message: CANNOT_DELETE_HAS_TICKETS_MESSAGE,
        },
      });

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(revokeActiveTenantTokensMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('MSP_ADMIN responde 409 al intentar eliminar CLIENT con tickets no eliminados', async () => {
      resolveEffectiveContextMock.mockResolvedValue({
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
      });

      const targetClient = makeOrg({
        id: 'client-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-org-1',
      });
      managerFindOneMock.mockResolvedValueOnce(targetClient);
      membershipFindMock.mockResolvedValueOnce([]);
      assetCountMock.mockResolvedValueOnce(0);
      ticketCountMock.mockResolvedValueOnce(2);

      await expect(
        service.remove(mspActor, 'client-1', 1),
      ).rejects.toMatchObject({
        response: {
          statusCode: 409,
          message: CANNOT_DELETE_HAS_TICKETS_MESSAGE,
        },
      });

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(revokeActiveTenantTokensMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('PLATFORM_ADMIN responde 409 si la MSP o sus CLIENT eliminadas conservan tareas de mantenimiento no eliminadas', async () => {
      findUserForSessionValidationMock.mockResolvedValue({
        id: 'admin-1',
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const deletedClient = makeOrg({
        id: 'client-del-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-1',
        deletedAt: new Date('2026-11-20T00:00:00.000Z'),
      });
      const targetMsp = makeOrg({ id: 'msp-1', type: OrganizationType.MSP });

      managerFindMock
        .mockResolvedValueOnce([deletedClient])
        .mockResolvedValueOnce([deletedClient]);
      managerFindOneMock.mockResolvedValueOnce(targetMsp);
      membershipFindMock.mockResolvedValueOnce([]);
      assetCountMock.mockResolvedValueOnce(0);
      ticketCountMock.mockResolvedValueOnce(0);
      maintenanceTaskCountMock.mockResolvedValueOnce(1);

      await expect(
        service.remove(platformActor, 'msp-1', 1),
      ).rejects.toMatchObject({
        response: {
          statusCode: 409,
          message: CANNOT_DELETE_HAS_MAINTENANCE_TASKS_MESSAGE,
        },
      });

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(revokeActiveTenantTokensMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('MSP_ADMIN responde 409 al intentar eliminar CLIENT con tareas de mantenimiento no eliminadas', async () => {
      resolveEffectiveContextMock.mockResolvedValue({
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
      });

      const targetClient = makeOrg({
        id: 'client-1',
        type: OrganizationType.CLIENT,
        mspId: 'msp-org-1',
      });
      managerFindOneMock.mockResolvedValueOnce(targetClient);
      membershipFindMock.mockResolvedValueOnce([]);
      assetCountMock.mockResolvedValueOnce(0);
      ticketCountMock.mockResolvedValueOnce(0);
      maintenanceTaskCountMock.mockResolvedValueOnce(2);

      await expect(
        service.remove(mspActor, 'client-1', 1),
      ).rejects.toMatchObject({
        response: {
          statusCode: 409,
          message: CANNOT_DELETE_HAS_MAINTENANCE_TASKS_MESSAGE,
        },
      });

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(revokeActiveTenantTokensMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
    });

    it('MSP_ADMIN intentando eliminar su propia MSP recibe 403 ForbiddenException', async () => {
      resolveEffectiveContextMock.mockResolvedValue({
        orgId: 'msp-org-1',
        mspId: 'msp-org-1',
        role: Role.MSP_ADMIN,
      });

      managerFindOneMock.mockResolvedValueOnce(
        makeOrg({
          id: 'msp-org-1',
          type: OrganizationType.MSP,
        }),
      );

      await expect(
        service.remove(mspActor, 'msp-org-1', 1),
      ).rejects.toThrow(ForbiddenException);

      expect(managerSaveMock).not.toHaveBeenCalled();
      expect(revokeActiveTenantTokensMock).not.toHaveBeenCalled();
      expect(recordMock).not.toHaveBeenCalled();
    });
  });
});
