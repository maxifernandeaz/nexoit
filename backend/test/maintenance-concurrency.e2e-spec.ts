import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import {
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../src/database/entities/enums.js';
import { MaintenanceTask } from '../src/database/entities/maintenance-task.entity.js';
import { Membership } from '../src/database/entities/membership.entity.js';
import { Organization } from '../src/database/entities/organization.entity.js';
import { User } from '../src/database/entities/user.entity.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import type { MaintenanceTaskResponseDto } from '../src/modules/maintenance/dto/maintenance-task-response.dto.js';
import { CSRF_HEADERS } from './helpers/csrf.js';
import { truncateAll } from './helpers/test-db.js';

describe('Maintenance Endpoints (e2e) - Concurrencia', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let tokenService: TokenService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    dataSource = app.get(DataSource);
    tokenService = app.get(TokenService);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  beforeEach(async () => {
    await truncateAll(dataSource);
  });

  function http() {
    const server = app.getHttpServer();
    return {
      post: (urlPath: string) =>
        request(server).post(urlPath).set(CSRF_HEADERS),
      patch: (urlPath: string) =>
        request(server).patch(urlPath).set(CSRF_HEADERS),
      delete: (urlPath: string) =>
        request(server).delete(urlPath).set(CSRF_HEADERS),
    };
  }

  async function createDbUser(
    params: {
      email?: string;
      fullName?: string;
      platformRole?: Role | null;
    } = {},
  ): Promise<User> {
    const repo = dataSource.getRepository(User);
    return repo.save(
      repo.create({
        id: randomUUID(),
        email: params.email ?? `user-${randomUUID()}@example.com`,
        fullName: params.fullName ?? 'Concurrency User',
        passwordHash: 'dummy-hash',
        platformRole: params.platformRole ?? null,
        isActive: true,
        deletedAt: null,
        sessionVersion: 0,
      }),
    );
  }

  async function createDbOrganization(params: {
    name?: string;
    slug?: string;
    type: OrganizationType;
    mspId?: string | null;
  }): Promise<Organization> {
    const repo = dataSource.getRepository(Organization);
    const id = randomUUID();
    return repo.save(
      repo.create({
        id,
        name: params.name ?? `Org ${id.slice(0, 8)}`,
        slug: params.slug ?? `slug-${id.slice(0, 8)}`,
        type: params.type,
        status: OrganizationStatus.ACTIVE,
        mspId: params.mspId ?? null,
        deletedAt: null,
      }),
    );
  }

  async function createDbMembership(params: {
    userId: string;
    organizationId: string;
    role: Role;
    isActive?: boolean;
  }): Promise<Membership> {
    const repo = dataSource.getRepository(Membership);
    return repo.save(
      repo.create({
        id: randomUUID(),
        userId: params.userId,
        organizationId: params.organizationId,
        role: params.role,
        isActive: params.isActive ?? true,
      }),
    );
  }

  async function createDbMaintenanceTask(params: {
    mspId: string;
    organizationId: string;
    taskNumber: number;
    createdByUserId: string;
    assignedToId?: string | null;
    status?: MaintenanceStatus;
    frequency?: MaintenanceFrequency;
  }): Promise<MaintenanceTask> {
    const repo = dataSource.getRepository(MaintenanceTask);
    return repo.save(
      repo.create({
        id: randomUUID(),
        mspId: params.mspId,
        organizationId: params.organizationId,
        taskNumber: params.taskNumber,
        code: `MNT-${String(params.taskNumber).padStart(4, '0')}`,
        title: `Tarea Race ${params.taskNumber}`,
        description: 'Prueba de concurrencia',
        status: params.status ?? MaintenanceStatus.SCHEDULED,
        priority: MaintenancePriority.MEDIUM,
        frequency: params.frequency ?? MaintenanceFrequency.NONE,
        scheduledAt: new Date('2026-12-15T10:00:00.000Z'),
        createdByUserId: params.createdByUserId,
        assignedToId: params.assignedToId ?? null,
      }),
    );
  }

  function signAccessToken(params: {
    user: User;
    org: Organization;
    role: Role;
  }): string {
    return tokenService.generateAccessToken({
      userId: params.user.id,
      orgId: params.org.id,
      mspId:
        params.org.type === OrganizationType.MSP
          ? params.org.id
          : params.org.mspId,
      role: params.role,
      platformRole: params.user.platformRole,
      sessionVersion: params.user.sessionVersion,
    });
  }

  it('creación concurrente de tareas en la misma MSP genera numeración secuencial sin colisiones de taskNumber/code', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const clientA = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const clientB = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const mspAdmin = await createDbUser();
    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });

    const token = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    const responses = await Promise.all(
      [clientA.id, clientB.id, clientA.id, clientB.id, clientA.id].map(
        (organizationId, idx) =>
          http()
            .post('/api/maintenance')
            .set('Authorization', `Bearer ${token}`)
            .send({
              organizationId,
              title: `Mantenimiento concurrente ${idx + 1}`,
              scheduledAt: '2026-12-15T12:00:00.000Z',
            }),
      ),
    );

    expect(responses.every((res) => res.status === 201)).toBe(true);

    const createdNumbers = responses
      .map((res) => (res.body as MaintenanceTaskResponseDto).taskNumber)
      .sort((a, b) => a - b);
    expect(createdNumbers).toEqual([1, 2, 3, 4, 5]);

    const createdCodes = responses
      .map((res) => (res.body as MaintenanceTaskResponseDto).code)
      .sort();
    expect(createdCodes).toEqual([
      'MNT-0001',
      'MNT-0002',
      'MNT-0003',
      'MNT-0004',
      'MNT-0005',
    ]);
  });

  it('transición concurrente a COMPLETED en tarea recurrente nunca duplica la tarea sucesora ni viola uq_maintenance_tasks_previous_task_id', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const client = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const mspAdmin = await createDbUser();
    const mspTech = await createDbUser();

    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });
    await createDbMembership({
      userId: mspTech.id,
      organizationId: msp.id,
      role: Role.MSP_TECHNICIAN,
    });

    const task = await createDbMaintenanceTask({
      mspId: msp.id,
      organizationId: client.id,
      taskNumber: 1,
      createdByUserId: mspAdmin.id,
      status: MaintenanceStatus.IN_PROGRESS,
      frequency: MaintenanceFrequency.MONTHLY,
    });

    const adminToken = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });
    const techToken = signAccessToken({
      user: mspTech,
      org: msp,
      role: Role.MSP_TECHNICIAN,
    });

    const [resA, resB] = await Promise.all([
      http()
        .patch(`/api/maintenance/${task.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: MaintenanceStatus.COMPLETED,
          completionNotes: 'Cerrado por admin',
        }),
      http()
        .patch(`/api/maintenance/${task.id}`)
        .set('Authorization', `Bearer ${techToken}`)
        .send({
          status: MaintenanceStatus.COMPLETED,
          completionNotes: 'Cerrado por técnico',
        }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const successors = await dataSource.getRepository(MaintenanceTask).find({
      where: { previousTaskId: task.id },
    });
    expect(successors).toHaveLength(1);
    expect(successors[0].code).toBe('MNT-0002');
    expect(successors[0].status).toBe(MaintenanceStatus.SCHEDULED);
  });

  it('asignación concurrente de técnico MSP y desactivación de membership nunca deja assignedToId apuntando a técnico inactivo ni produce deadlocks', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const client = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const mspAdmin = await createDbUser();
    const mspTech = await createDbUser();

    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });
    await createDbMembership({
      userId: mspTech.id,
      organizationId: msp.id,
      role: Role.MSP_TECHNICIAN,
    });

    const existingTask = await createDbMaintenanceTask({
      mspId: msp.id,
      organizationId: client.id,
      taskNumber: 1,
      createdByUserId: mspAdmin.id,
      assignedToId: null,
    });

    const token = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    const [patchTaskRes, createTaskRes, deactivateRes] = await Promise.all([
      http()
        .patch(`/api/maintenance/${existingTask.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          status: MaintenanceStatus.IN_PROGRESS,
          assignedToId: mspTech.id,
        }),
      http()
        .post('/api/maintenance')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: client.id,
          title: 'Tarea asignación concurrente',
          scheduledAt: '2026-12-20T10:00:00.000Z',
          assignedToId: mspTech.id,
        }),
      http()
        .patch(`/api/users/${mspTech.id}/membership`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          isActive: false,
        }),
    ]);

    expect([200, 400]).toContain(patchTaskRes.status);
    expect([201, 400]).toContain(createTaskRes.status);
    expect(deactivateRes.status).toBe(200);

    const membership = await dataSource.getRepository(Membership).findOne({
      where: { userId: mspTech.id, organizationId: msp.id },
    });
    expect(membership?.isActive).toBe(false);

    const orphanedAssigned = await dataSource
      .getRepository(MaintenanceTask)
      .find({
        where: { assignedToId: mspTech.id },
        withDeleted: false,
      });
    expect(orphanedAssigned).toHaveLength(0);
  });

  it('PATCH concurrente sobre tarea asignada y baja de técnico (DELETE /api/users/:id) evita deadlocks y nunca deja assignedToId huérfano', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const client = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const mspAdmin = await createDbUser();
    const mspTech = await createDbUser();

    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });
    await createDbMembership({
      userId: mspTech.id,
      organizationId: msp.id,
      role: Role.MSP_TECHNICIAN,
    });

    const assignedTask = await createDbMaintenanceTask({
      mspId: msp.id,
      organizationId: client.id,
      taskNumber: 1,
      createdByUserId: mspAdmin.id,
      assignedToId: mspTech.id,
      status: MaintenanceStatus.IN_PROGRESS,
    });

    const token = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    const [patchRes, createRes, deleteTechRes] = await Promise.all([
      http()
        .patch(`/api/maintenance/${assignedTask.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Título actualizado en carrera' }),
      http()
        .post('/api/maintenance')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: client.id,
          title: 'Tarea nueva asignada',
          scheduledAt: '2026-12-22T10:00:00.000Z',
          assignedToId: mspTech.id,
        }),
      http()
        .delete(`/api/users/${mspTech.id}?organizationId=${msp.id}`)
        .set('Authorization', `Bearer ${token}`),
    ]);

    expect(patchRes.status).toBe(200);
    expect([201, 400]).toContain(createRes.status);
    expect(deleteTechRes.status).toBe(204);

    const deletedTech = await dataSource.getRepository(User).findOne({
      where: { id: mspTech.id },
      withDeleted: true,
    });
    expect(deletedTech?.deletedAt).not.toBeNull();

    const reloadedTask = await dataSource
      .getRepository(MaintenanceTask)
      .findOne({ where: { id: assignedTask.id } });
    expect(reloadedTask?.title).toBe('Título actualizado en carrera');
    expect(reloadedTask?.assignedToId).toBeNull();

    const orphanedAssigned = await dataSource
      .getRepository(MaintenanceTask)
      .find({
        where: { assignedToId: mspTech.id },
        withDeleted: false,
      });
    expect(orphanedAssigned).toHaveLength(0);
  });

  it('creación concurrente de tarea de mantenimiento con baja de CLIENT (DELETE /api/organizations/:id) mantiene invariante sin tareas huérfanas', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const client = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const mspAdmin = await createDbUser();

    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });

    const token = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    const [createTaskRes, deleteOrgRes] = await Promise.all([
      http()
        .post('/api/maintenance')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: client.id,
          title: 'Mantenimiento vs Baja CLIENT',
          scheduledAt: '2026-12-25T10:00:00.000Z',
        }),
      http()
        .delete(`/api/organizations/${client.id}`)
        .set('Authorization', `Bearer ${token}`),
    ]);

    const reloadedClient = await dataSource
      .getRepository(Organization)
      .findOne({
        where: { id: client.id },
        withDeleted: true,
      });
    const activeTasksCount = await dataSource
      .getRepository(MaintenanceTask)
      .count({
        where: { organizationId: client.id },
        withDeleted: false,
      });

    if (deleteOrgRes.status === 204) {
      expect(createTaskRes.status).toBe(404);
      expect(reloadedClient?.deletedAt).not.toBeNull();
      expect(activeTasksCount).toBe(0);
    } else {
      expect(deleteOrgRes.status).toBe(409);
      expect(createTaskRes.status).toBe(201);
      expect(reloadedClient?.deletedAt).toBeNull();
      expect(activeTasksCount).toBe(1);
    }
  });
});
