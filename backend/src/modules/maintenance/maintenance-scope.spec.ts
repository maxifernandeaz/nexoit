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
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { MaintenanceTask } from '../../database/entities/maintenance-task.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { MaintenanceScopeService } from './maintenance-scope.service.js';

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

function makeTask(overrides: Partial<MaintenanceTask>): MaintenanceTask {
  return {
    id: '77777777-7777-4777-8777-777777777777',
    mspId: '11111111-1111-4111-8111-111111111111',
    organizationId: '22222222-2222-4222-8222-222222222222',
    taskNumber: 1,
    code: 'MNT-0001',
    title: 'Mantenimiento preventivo',
    description: null,
    status: MaintenanceStatus.SCHEDULED,
    priority: MaintenancePriority.MEDIUM,
    frequency: MaintenanceFrequency.NONE,
    scheduledAt: new Date('2026-12-01T10:00:00.000Z'),
    startedAt: null,
    completedAt: null,
    cancelledAt: null,
    completionNotes: null,
    cancellationReason: null,
    createdByUserId: '66666666-6666-4666-8666-666666666666',
    assignedToId: null,
    assetId: null,
    previousTaskId: null,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as MaintenanceTask;
}

describe('MaintenanceScopeService', () => {
  const mspId = '11111111-1111-4111-8111-111111111111';
  const clientAId = '22222222-2222-4222-8222-222222222222';
  const clientBId = '33333333-3333-4333-8333-333333333333';
  const otherMspId = '44444444-4444-4444-8444-444444444444';
  const otherClientId = '55555555-5555-4555-8555-555555555555';
  const userId = '66666666-6666-4666-8666-666666666666';
  const taskId = '77777777-7777-4777-8777-777777777777';

  let orgFindOneMock: ReturnType<typeof vi.fn>;
  let orgFindMock: ReturnType<typeof vi.fn>;
  let taskFindOneMock: ReturnType<typeof vi.fn>;
  let auditRecordMock: ReturnType<typeof vi.fn>;
  let service: MaintenanceScopeService;

  beforeEach(() => {
    orgFindOneMock = vi.fn();
    orgFindMock = vi.fn();
    taskFindOneMock = vi.fn();
    auditRecordMock = vi.fn().mockResolvedValue(undefined);

    const orgRepo = {
      findOne: orgFindOneMock,
      find: orgFindMock,
    } as unknown as Repository<Organization>;
    const taskRepo = {
      findOne: taskFindOneMock,
    } as unknown as Repository<MaintenanceTask>;
    const auditService = {
      record: auditRecordMock,
    } as unknown as AuditService;

    service = new MaintenanceScopeService(orgRepo, taskRepo, auditService);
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

    it('rechaza PLATFORM_ADMIN con 403 en mutación, listado y acceso por ID sin auditar cross-tenant', async () => {
      await expect(
        service.resolveForMutation(platformAuth, clientAId, {
          requireActive: true,
        }),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.resolveForList(platformAuth, undefined, {}),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.resolveTaskAccess(platformAuth, taskId, {
          requireActiveOrg: false,
        }),
      ).rejects.toThrow(ForbiddenException);

      expect(auditRecordMock).not.toHaveBeenCalled();
    });

    it('rechaza contexto sin orgId/role/mspId con 403', async () => {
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
        service.resolveForList(incompleteAuth, undefined, {}),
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

    it('exige organizationId en POST (400 si falta) y valida CLIENT ACTIVE de su MSP', async () => {
      await expect(
        service.resolveForMutation(mspAdminAuth, undefined, {
          requireActive: true,
        }),
      ).rejects.toThrow(BadRequestException);

      const clientA = makeOrg({
        id: clientAId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId,
      });
      orgFindOneMock.mockResolvedValueOnce(clientA);

      await expect(
        service.resolveForMutation(mspTechAuth, clientAId, {
          requireActive: true,
        }),
      ).resolves.toEqual({
        actorRole: Role.MSP_TECHNICIAN,
        targetOrg: clientA,
      });
    });

    it('en listado sin organizationId agrega todas las CLIENT de su MSP (incluidas SUSPENDED)', async () => {
      orgFindMock.mockResolvedValueOnce([{ id: clientAId }, { id: clientBId }]);

      const result = await service.resolveForList(mspTechAuth, undefined, {});
      expect(result).toEqual({
        actorRole: Role.MSP_TECHNICIAN,
        clientOrgIds: [clientAId, clientBId],
      });
      expect(orgFindMock).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { mspId, type: OrganizationType.CLIENT },
          withDeleted: false,
        }),
      );
    });

    it('responde 404 y audita auth.cross_tenant_denied cuando la CLIENT o la MaintenanceTask pertenecen a otra MSP', async () => {
      orgFindOneMock.mockResolvedValueOnce(
        makeOrg({
          id: otherClientId,
          type: OrganizationType.CLIENT,
          mspId: otherMspId,
        }),
      );

      await expect(
        service.resolveForList(
          mspAdminAuth,
          otherClientId,
          {},
          { method: 'GET' },
        ),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'Organization',
          entityId: otherClientId,
          organizationId: mspId,
        }),
      );

      auditRecordMock.mockClear();

      const foreignTask = makeTask({
        id: taskId,
        mspId: otherMspId,
        organizationId: otherClientId,
        organization: makeOrg({
          id: otherClientId,
          type: OrganizationType.CLIENT,
          mspId: otherMspId,
        }),
      });
      taskFindOneMock.mockResolvedValueOnce(foreignTask);

      await expect(
        service.resolveTaskAccess(
          mspTechAuth,
          taskId,
          { requireActiveOrg: false },
          { method: 'GET' },
        ),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'MaintenanceTask',
          entityId: taskId,
          organizationId: mspId,
        }),
      );
    });

    it('permite lectura sobre CLIENT SUSPENDED pero bloquea mutación con 409 Conflict', async () => {
      const suspendedOrg = makeOrg({
        id: clientAId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId,
      });
      const taskInSuspended = makeTask({
        id: taskId,
        mspId,
        organizationId: clientAId,
        organization: suspendedOrg,
      });

      taskFindOneMock.mockResolvedValue(taskInSuspended);

      await expect(
        service.resolveTaskAccess(mspTechAuth, taskId, {
          requireActiveOrg: false,
        }),
      ).resolves.toBe(taskInSuspended);

      await expect(
        service.resolveTaskAccess(mspAdminAuth, taskId, {
          requireActiveOrg: true,
          requireWrite: true,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('diferencia 403 intra-tenant en DELETE para MSP_TECHNICIAN frente a MSP_ADMIN', async () => {
      const activeOrg = makeOrg({
        id: clientAId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId,
      });
      const task = makeTask({
        id: taskId,
        mspId,
        organizationId: clientAId,
        organization: activeOrg,
      });
      taskFindOneMock.mockResolvedValue(task);

      await expect(
        service.resolveTaskAccess(mspTechAuth, taskId, {
          requireActiveOrg: true,
          requireDelete: true,
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(auditRecordMock).not.toHaveBeenCalled();

      await expect(
        service.resolveTaskAccess(mspAdminAuth, taskId, {
          requireActiveOrg: true,
          requireDelete: true,
        }),
      ).resolves.toBe(task);
    });

    it('responde 404 sin auditoría cross-tenant si la tarea no existe o fue eliminada lógicamente', async () => {
      taskFindOneMock.mockResolvedValueOnce(null);
      await expect(
        service.resolveTaskAccess(mspAdminAuth, taskId, {
          requireActiveOrg: false,
        }),
      ).rejects.toThrow(NotFoundException);

      taskFindOneMock.mockResolvedValueOnce(
        makeTask({ deletedAt: new Date() }),
      );
      await expect(
        service.resolveTaskAccess(mspAdminAuth, taskId, {
          requireActiveOrg: false,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).not.toHaveBeenCalled();
    });
  });

  describe('Sesión CLIENT (MSP_* en CLIENT, CLIENT_ADMIN y CLIENT_USER)', () => {
    const mspTechInClientAuth: AuthContext = {
      userId,
      sessionId: 'sess-2',
      familyId: 'fam-2',
      orgId: clientAId,
      mspId,
      role: Role.MSP_TECHNICIAN,
      platformRole: null,
      sessionVersion: 0,
    };

    const clientAdminAuth: AuthContext = {
      ...mspTechInClientAuth,
      role: Role.CLIENT_ADMIN,
    };

    const clientUserAuth: AuthContext = {
      ...mspTechInClientAuth,
      role: Role.CLIENT_USER,
    };

    it('en sesión CLIENT de MSP_*, omite organizationId usando auth.orgId y audita 404 si difiere', async () => {
      const clientA = makeOrg({
        id: clientAId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId,
      });
      orgFindOneMock.mockResolvedValueOnce(clientA);

      await expect(
        service.resolveForMutation(mspTechInClientAuth, undefined, {
          requireActive: true,
        }),
      ).resolves.toEqual({
        actorRole: Role.MSP_TECHNICIAN,
        targetOrg: clientA,
      });

      await expect(
        service.resolveForMutation(
          mspTechInClientAuth,
          clientBId,
          { requireActive: true },
          { method: 'POST' },
        ),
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

    it('permite lectura a CLIENT_ADMIN y CLIENT_USER dentro de auth.orgId y deniega mutaciones con 403 sin auditar cross-tenant', async () => {
      const clientA = makeOrg({
        id: clientAId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId,
      });
      const taskInClientA = makeTask({
        id: taskId,
        mspId,
        organizationId: clientAId,
        organization: clientA,
      });

      for (const clientRoleAuth of [clientAdminAuth, clientUserAuth]) {
        await expect(
          service.resolveForList(clientRoleAuth, undefined, {}),
        ).resolves.toEqual({
          actorRole: clientRoleAuth.role,
          clientOrgIds: [clientAId],
        });

        taskFindOneMock.mockResolvedValueOnce(taskInClientA);
        await expect(
          service.resolveTaskAccess(clientRoleAuth, taskId, {
            requireActiveOrg: false,
          }),
        ).resolves.toBe(taskInClientA);

        await expect(
          service.resolveForMutation(clientRoleAuth, undefined, {
            requireActive: true,
          }),
        ).rejects.toThrow(ForbiddenException);

        await expect(
          service.resolveTaskAccess(clientRoleAuth, taskId, {
            requireActiveOrg: true,
            requireWrite: true,
          }),
        ).rejects.toThrow(ForbiddenException);

        await expect(
          service.resolveTaskAccess(clientRoleAuth, taskId, {
            requireActiveOrg: true,
            requireDelete: true,
          }),
        ).rejects.toThrow(ForbiddenException);
      }

      expect(auditRecordMock).not.toHaveBeenCalled();
    });

    it('responde 404 y audita auth.cross_tenant_denied cuando CLIENT_* o sesión CLIENT solicita otra CLIENT o tarea de otro tenant', async () => {
      await expect(
        service.resolveForList(
          clientAdminAuth,
          clientBId,
          {},
          { method: 'GET' },
        ),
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

      taskFindOneMock.mockResolvedValueOnce(
        makeTask({
          id: taskId,
          mspId,
          organizationId: clientBId,
          organization: makeOrg({ id: clientBId, mspId }),
        }),
      );

      await expect(
        service.resolveTaskAccess(
          clientUserAuth,
          taskId,
          { requireActiveOrg: false },
          { method: 'GET' },
        ),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'MaintenanceTask',
          entityId: taskId,
          organizationId: clientAId,
        }),
      );
    });
  });
});
