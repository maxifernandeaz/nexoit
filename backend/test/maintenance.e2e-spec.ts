import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { Asset } from '../src/database/entities/asset.entity.js';
import { AuditLog } from '../src/database/entities/audit-log.entity.js';
import {
  AssetCategory,
  AssetStatus,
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
import type {
  MaintenanceTaskListResponseDto,
  MaintenanceTaskResponseDto,
} from '../src/modules/maintenance/dto/maintenance-task-response.dto.js';
import { CSRF_HEADERS } from './helpers/csrf.js';
import { truncateAll } from './helpers/test-db.js';

describe('Maintenance Endpoints (e2e)', () => {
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

  afterEach(() => {
    vi.useRealTimers();
  });

  function http() {
    const server = app.getHttpServer();
    return {
      get: (urlPath: string) => request(server).get(urlPath),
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
      isActive?: boolean;
      deletedAt?: Date | null;
      sessionVersion?: number;
    } = {},
  ): Promise<User> {
    const repo = dataSource.getRepository(User);
    return repo.save(
      repo.create({
        id: randomUUID(),
        email: params.email ?? `user-${randomUUID()}@example.com`,
        fullName: params.fullName ?? 'Test User',
        passwordHash: 'dummy-hash',
        platformRole: params.platformRole ?? null,
        isActive: params.isActive ?? true,
        deletedAt: params.deletedAt ?? null,
        sessionVersion: params.sessionVersion ?? 0,
      }),
    );
  }

  async function createDbOrganization(params: {
    name?: string;
    slug?: string;
    type: OrganizationType;
    status?: OrganizationStatus;
    mspId?: string | null;
    deletedAt?: Date | null;
  }): Promise<Organization> {
    const repo = dataSource.getRepository(Organization);
    const id = randomUUID();
    return repo.save(
      repo.create({
        id,
        name: params.name ?? `Org ${id.slice(0, 8)}`,
        slug: params.slug ?? `slug-${id.slice(0, 8)}`,
        type: params.type,
        status: params.status ?? OrganizationStatus.ACTIVE,
        mspId: params.mspId ?? null,
        deletedAt: params.deletedAt ?? null,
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

  async function createDbAsset(params: {
    organizationId: string;
    assignedUserId?: string | null;
    name?: string;
    assetTag?: string | null;
    category?: AssetCategory;
    status?: AssetStatus;
    deletedAt?: Date | null;
  }): Promise<Asset> {
    const repo = dataSource.getRepository(Asset);
    return repo.save(
      repo.create({
        id: randomUUID(),
        organizationId: params.organizationId,
        assignedUserId: params.assignedUserId ?? null,
        name: params.name ?? 'Servidor Rack',
        assetTag: params.assetTag ?? null,
        category: params.category ?? AssetCategory.SERVER,
        status: params.status ?? AssetStatus.IN_STOCK,
        deletedAt: params.deletedAt ?? null,
      }),
    );
  }

  async function createDbMaintenanceTask(params: {
    mspId: string;
    organizationId: string;
    taskNumber: number;
    code?: string;
    title?: string;
    description?: string | null;
    status?: MaintenanceStatus;
    priority?: MaintenancePriority;
    frequency?: MaintenanceFrequency;
    scheduledAt?: Date;
    startedAt?: Date | null;
    completedAt?: Date | null;
    cancelledAt?: Date | null;
    completionNotes?: string | null;
    cancellationReason?: string | null;
    createdByUserId: string;
    assignedToId?: string | null;
    assetId?: string | null;
    previousTaskId?: string | null;
    deletedAt?: Date | null;
  }): Promise<MaintenanceTask> {
    const repo = dataSource.getRepository(MaintenanceTask);
    return repo.save(
      repo.create({
        id: randomUUID(),
        mspId: params.mspId,
        organizationId: params.organizationId,
        taskNumber: params.taskNumber,
        code:
          params.code ?? `MNT-${String(params.taskNumber).padStart(4, '0')}`,
        title: params.title ?? `Tarea ${params.taskNumber}`,
        description: params.description ?? null,
        status: params.status ?? MaintenanceStatus.SCHEDULED,
        priority: params.priority ?? MaintenancePriority.MEDIUM,
        frequency: params.frequency ?? MaintenanceFrequency.NONE,
        scheduledAt: params.scheduledAt ?? new Date('2026-12-10T10:00:00.000Z'),
        startedAt: params.startedAt ?? null,
        completedAt: params.completedAt ?? null,
        cancelledAt: params.cancelledAt ?? null,
        completionNotes: params.completionNotes ?? null,
        cancellationReason: params.cancellationReason ?? null,
        createdByUserId: params.createdByUserId,
        assignedToId: params.assignedToId ?? null,
        assetId: params.assetId ?? null,
        previousTaskId: params.previousTaskId ?? null,
        deletedAt: params.deletedAt ?? null,
      }),
    );
  }

  function signAccessToken(params: {
    user: User;
    org: Organization | null;
    role: Role | null;
  }): string {
    return tokenService.generateAccessToken({
      userId: params.user.id,
      orgId: params.org ? params.org.id : null,
      mspId: params.org
        ? params.org.type === OrganizationType.MSP
          ? params.org.id
          : params.org.mspId
        : null,
      role: params.role,
      platformRole: params.user.platformRole,
      sessionVersion: params.user.sessionVersion,
    });
  }

  it('CRUD completo, numeración independiente por MSP sin reutilización tras DELETE, validación de DTOs y resumen sin mspId/email', async () => {
    vi.setSystemTime(new Date('2026-11-15T12:00:00.000Z'));

    const msp1 = await createDbOrganization({
      name: 'MSP Uno',
      type: OrganizationType.MSP,
    });
    const msp2 = await createDbOrganization({
      name: 'MSP Dos',
      type: OrganizationType.MSP,
    });
    const client1 = await createDbOrganization({
      name: 'Cliente 1',
      type: OrganizationType.CLIENT,
      mspId: msp1.id,
    });
    const client2 = await createDbOrganization({
      name: 'Cliente 2',
      type: OrganizationType.CLIENT,
      mspId: msp2.id,
    });

    const msp1Admin = await createDbUser({
      email: 'admin1@msp1.test',
      fullName: 'Admin MSP 1',
    });
    const msp1Tech = await createDbUser({
      email: 'tech1@msp1.test',
      fullName: 'Tech MSP 1',
    });
    const msp2Admin = await createDbUser({
      email: 'admin2@msp2.test',
      fullName: 'Admin MSP 2',
    });

    await createDbMembership({
      userId: msp1Admin.id,
      organizationId: msp1.id,
      role: Role.MSP_ADMIN,
    });
    await createDbMembership({
      userId: msp1Tech.id,
      organizationId: msp1.id,
      role: Role.MSP_TECHNICIAN,
    });
    await createDbMembership({
      userId: msp2Admin.id,
      organizationId: msp2.id,
      role: Role.MSP_ADMIN,
    });

    const asset1 = await createDbAsset({
      organizationId: client1.id,
      name: 'Firewall Principal',
      assetTag: 'FW-01',
      category: AssetCategory.NETWORK,
      status: AssetStatus.ACTIVE,
    });

    const token1 = signAccessToken({
      user: msp1Admin,
      org: msp1,
      role: Role.MSP_ADMIN,
    });
    const token2 = signAccessToken({
      user: msp2Admin,
      org: msp2,
      role: Role.MSP_ADMIN,
    });

    // POST requiere organizationId en sesión MSP y rechaza null en campos no anulables
    await http()
      .post('/api/maintenance')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        title: 'Sin org',
        scheduledAt: '2026-12-10T10:00:00.000Z',
      })
      .expect(400);

    await http()
      .post('/api/maintenance')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        organizationId: client1.id,
        title: null,
        scheduledAt: '2026-12-10T10:00:00.000Z',
      })
      .expect(400);

    await http()
      .post('/api/maintenance')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        organizationId: client1.id,
        title: 'Con scheduledAt nulo',
        scheduledAt: null,
      })
      .expect(400);

    // Creación válida con fecha futura y offset negativo -> normalizada a UTC
    const create1 = await http()
      .post('/api/maintenance')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        organizationId: client1.id,
        title: '  Limpieza Firewall  ',
        description: '   ',
        priority: MaintenancePriority.HIGH,
        frequency: MaintenanceFrequency.MONTHLY,
        scheduledAt: '2026-12-15T10:00:00-03:00',
        assignedToId: msp1Tech.id,
        assetId: asset1.id,
      })
      .expect(201);

    const body1 = create1.body as MaintenanceTaskResponseDto &
      Record<string, unknown>;
    expect(body1.taskNumber).toBe(1);
    expect(body1.code).toBe('MNT-0001');
    expect(body1.title).toBe('Limpieza Firewall');
    expect(body1.description).toBeNull();
    expect(body1.status).toBe(MaintenanceStatus.SCHEDULED);
    expect(body1.priority).toBe(MaintenancePriority.HIGH);
    expect(body1.frequency).toBe(MaintenanceFrequency.MONTHLY);
    expect(body1.scheduledAt).toBe('2026-12-15T13:00:00.000Z');
    expect(body1.isOverdue).toBe(false);
    expect(body1.createdBy).toEqual({
      id: msp1Admin.id,
      fullName: 'Admin MSP 1',
    });
    expect(body1.assignedTo).toEqual({
      id: msp1Tech.id,
      fullName: 'Tech MSP 1',
    });
    expect(body1.asset).toEqual({
      id: asset1.id,
      name: 'Firewall Principal',
      assetTag: 'FW-01',
      category: AssetCategory.NETWORK,
      status: AssetStatus.ACTIVE,
    });
    expect(body1).not.toHaveProperty('mspId');
    expect(body1).not.toHaveProperty('deletedAt');
    expect(body1.createdBy).not.toHaveProperty('email');
    expect(body1.assignedTo).not.toHaveProperty('email');

    // MSP 2 inicia su propia secuencia independiente en MNT-0001
    const createMsp2 = await http()
      .post('/api/maintenance')
      .set('Authorization', `Bearer ${token2}`)
      .send({
        organizationId: client2.id,
        title: 'Revisión UPS MSP 2',
        scheduledAt: '2020-01-01T08:00:00.000Z',
      })
      .expect(201);

    const bodyMsp2 = createMsp2.body as MaintenanceTaskResponseDto;
    expect(bodyMsp2.taskNumber).toBe(1);
    expect(bodyMsp2.code).toBe('MNT-0001');
    expect(bodyMsp2.isOverdue).toBe(true);

    // GET :id en MSP 1
    const detailRes = await http()
      .get(`/api/maintenance/${body1.id}`)
      .set('Authorization', `Bearer ${token1}`)
      .expect(200);
    expect((detailRes.body as MaintenanceTaskResponseDto).code).toBe(
      'MNT-0001',
    );

    // PATCH inválido: vacío {}, campos inmutables o null en no anulables
    await http()
      .patch(`/api/maintenance/${body1.id}`)
      .set('Authorization', `Bearer ${token1}`)
      .send({})
      .expect(400);

    await http()
      .patch(`/api/maintenance/${body1.id}`)
      .set('Authorization', `Bearer ${token1}`)
      .send({ code: 'MNT-9999' })
      .expect(400);

    await http()
      .patch(`/api/maintenance/${body1.id}`)
      .set('Authorization', `Bearer ${token1}`)
      .send({ priority: null })
      .expect(400);

    // DELETE por MSP_ADMIN y verificación de no reutilización de numeración
    await http()
      .delete(`/api/maintenance/${body1.id}`)
      .set('Authorization', `Bearer ${token1}`)
      .expect(204);

    await http()
      .get(`/api/maintenance/${body1.id}`)
      .set('Authorization', `Bearer ${token1}`)
      .expect(404);

    const createAfterDelete = await http()
      .post('/api/maintenance')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        organizationId: client1.id,
        title: 'Segunda tarea MSP 1',
        scheduledAt: '2026-12-20T10:00:00.000Z',
      })
      .expect(201);

    expect(
      (createAfterDelete.body as MaintenanceTaskResponseDto).taskNumber,
    ).toBe(2);
    expect((createAfterDelete.body as MaintenanceTaskResponseDto).code).toBe(
      'MNT-0002',
    );
  });

  it('matriz de roles y sesiones: PLATFORM_ADMIN 403, CLIENT_* solo lectura, MSP_TECHNICIAN sin DELETE, MSP_ADMIN DELETE en los 4 estados y sesión CLIENT de MSP_*', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const clientA = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const clientB = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });

    const platformAdmin = await createDbUser({
      platformRole: Role.PLATFORM_ADMIN,
    });
    const mspAdmin = await createDbUser();
    const mspTech = await createDbUser();
    const clientAdmin = await createDbUser();
    const clientUser = await createDbUser();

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
    await createDbMembership({
      userId: clientAdmin.id,
      organizationId: clientA.id,
      role: Role.CLIENT_ADMIN,
    });
    await createDbMembership({
      userId: clientUser.id,
      organizationId: clientA.id,
      role: Role.CLIENT_USER,
    });

    const platformToken = signAccessToken({
      user: platformAdmin,
      org: null,
      role: null,
    });
    const mspAdminToken = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });
    const mspTechToken = signAccessToken({
      user: mspTech,
      org: msp,
      role: Role.MSP_TECHNICIAN,
    });
    const mspTechInClientAToken = signAccessToken({
      user: mspTech,
      org: clientA,
      role: Role.MSP_TECHNICIAN,
    });
    const clientAdminToken = signAccessToken({
      user: clientAdmin,
      org: clientA,
      role: Role.CLIENT_ADMIN,
    });
    const clientUserToken = signAccessToken({
      user: clientUser,
      org: clientA,
      role: Role.CLIENT_USER,
    });

    const taskScheduled = await createDbMaintenanceTask({
      mspId: msp.id,
      organizationId: clientA.id,
      taskNumber: 1,
      status: MaintenanceStatus.SCHEDULED,
      createdByUserId: mspAdmin.id,
    });
    const taskInProgress = await createDbMaintenanceTask({
      mspId: msp.id,
      organizationId: clientA.id,
      taskNumber: 2,
      status: MaintenanceStatus.IN_PROGRESS,
      startedAt: new Date(),
      createdByUserId: mspAdmin.id,
    });
    const taskCompleted = await createDbMaintenanceTask({
      mspId: msp.id,
      organizationId: clientA.id,
      taskNumber: 3,
      status: MaintenanceStatus.COMPLETED,
      completedAt: new Date(),
      createdByUserId: mspAdmin.id,
    });
    const taskCancelled = await createDbMaintenanceTask({
      mspId: msp.id,
      organizationId: clientA.id,
      taskNumber: 4,
      status: MaintenanceStatus.CANCELLED,
      cancelledAt: new Date(),
      createdByUserId: mspAdmin.id,
    });

    // PLATFORM_ADMIN -> 403 en todos los endpoints
    await http()
      .get('/api/maintenance')
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(403);
    await http()
      .get(`/api/maintenance/${taskScheduled.id}`)
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(403);
    await http()
      .post('/api/maintenance')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        organizationId: clientA.id,
        title: 'Bloqueado',
        scheduledAt: '2026-12-10T10:00:00.000Z',
      })
      .expect(403);
    await http()
      .patch(`/api/maintenance/${taskScheduled.id}`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ title: 'Bloqueado' })
      .expect(403);
    await http()
      .delete(`/api/maintenance/${taskScheduled.id}`)
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(403);

    // CLIENT_ADMIN y CLIENT_USER -> solo lectura (403 en POST, PATCH, DELETE)
    for (const token of [clientAdminToken, clientUserToken]) {
      const listRes = await http()
        .get('/api/maintenance')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(
        (listRes.body as MaintenanceTaskListResponseDto).items,
      ).toHaveLength(4);

      await http()
        .get(`/api/maintenance/${taskScheduled.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      await http()
        .post('/api/maintenance')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Prohibido',
          scheduledAt: '2026-12-10T10:00:00.000Z',
        })
        .expect(403);

      await http()
        .patch(`/api/maintenance/${taskScheduled.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Prohibido' })
        .expect(403);

      await http()
        .delete(`/api/maintenance/${taskScheduled.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
    }

    // Sesión CLIENT de MSP_TECHNICIAN: POST/GET sin organizationId usa auth.orgId; si difiere -> 404 + audit
    const createdByTechInClient = await http()
      .post('/api/maintenance')
      .set('Authorization', `Bearer ${mspTechInClientAToken}`)
      .send({
        title: 'Creada en sesión CLIENT',
        scheduledAt: '2026-12-11T10:00:00.000Z',
      })
      .expect(201);
    expect(
      (createdByTechInClient.body as MaintenanceTaskResponseDto).organizationId,
    ).toBe(clientA.id);

    await http()
      .post('/api/maintenance')
      .set('Authorization', `Bearer ${mspTechInClientAToken}`)
      .send({
        organizationId: clientB.id,
        title: 'Otra client',
        scheduledAt: '2026-12-11T10:00:00.000Z',
      })
      .expect(404);

    await http()
      .get(`/api/maintenance?organizationId=${clientB.id}`)
      .set('Authorization', `Bearer ${mspTechInClientAToken}`)
      .expect(404);

    const crossAudit = await dataSource.getRepository(AuditLog).find({
      where: { action: 'auth.cross_tenant_denied' },
    });
    expect(crossAudit.length).toBeGreaterThanOrEqual(2);

    // MSP_TECHNICIAN puede operar PATCH, pero recibe 403 en DELETE
    await http()
      .patch(`/api/maintenance/${taskScheduled.id}`)
      .set('Authorization', `Bearer ${mspTechToken}`)
      .send({ title: 'Editada por técnico' })
      .expect(200);

    await http()
      .delete(`/api/maintenance/${taskScheduled.id}`)
      .set('Authorization', `Bearer ${mspTechToken}`)
      .expect(403);

    // MSP_ADMIN puede eliminar en cualquiera de los 4 estados
    for (const task of [
      taskScheduled,
      taskInProgress,
      taskCompleted,
      taskCancelled,
    ]) {
      await http()
        .delete(`/api/maintenance/${task.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .expect(204);
    }
  });

  it('reglas de ciclo de vida: scheduledAt solo editable en SCHEDULED, notas exclusivas por estado, terminales 409 y no-op en PATCH', async () => {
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

    const createRes = await http()
      .post('/api/maintenance')
      .set('Authorization', `Bearer ${token}`)
      .send({
        organizationId: client.id,
        title: 'Inspección eléctrica',
        scheduledAt: '2026-12-01T10:00:00.000Z',
      })
      .expect(201);
    const taskId = (createRes.body as MaintenanceTaskResponseDto).id;

    // Editar scheduledAt en SCHEDULED (con fecha pasada) -> 200 OK
    const rescheduled = await http()
      .patch(`/api/maintenance/${taskId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ scheduledAt: '2026-10-01T10:00:00.000Z' })
      .expect(200);
    expect((rescheduled.body as MaintenanceTaskResponseDto).scheduledAt).toBe(
      '2026-10-01T10:00:00.000Z',
    );
    expect((rescheduled.body as MaintenanceTaskResponseDto).isOverdue).toBe(
      true,
    );

    // No-op: enviar mismo scheduledAt con otro offset equivalente no genera save ni auditoría
    const auditsBeforeNoOp = await dataSource.getRepository(AuditLog).count();
    const noOpRes = await http()
      .patch(`/api/maintenance/${taskId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: '  Inspección eléctrica  ',
        scheduledAt: '2026-10-01T07:00:00-03:00',
      })
      .expect(200);
    expect((noOpRes.body as MaintenanceTaskResponseDto).title).toBe(
      'Inspección eléctrica',
    );
    const auditsAfterNoOp = await dataSource.getRepository(AuditLog).count();
    expect(auditsAfterNoOp).toBe(auditsBeforeNoOp);

    // Cambiar a IN_PROGRESS y editar scheduledAt simultáneamente -> 409
    await http()
      .patch(`/api/maintenance/${taskId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        status: MaintenanceStatus.IN_PROGRESS,
        scheduledAt: '2026-12-05T10:00:00.000Z',
      })
      .expect(409);

    // Pasar a IN_PROGRESS correctamente
    const inProgressRes = await http()
      .patch(`/api/maintenance/${taskId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: MaintenanceStatus.IN_PROGRESS })
      .expect(200);
    expect(
      (inProgressRes.body as MaintenanceTaskResponseDto).startedAt,
    ).not.toBeNull();

    // Estando en IN_PROGRESS, cambiar scheduledAt -> 409
    await http()
      .patch(`/api/maintenance/${taskId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ scheduledAt: '2026-12-06T10:00:00.000Z' })
      .expect(409);

    // Notas incompatibles -> 400
    await http()
      .patch(`/api/maintenance/${taskId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ completionNotes: 'No estoy completada' })
      .expect(400);

    await http()
      .patch(`/api/maintenance/${taskId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        status: MaintenanceStatus.COMPLETED,
        cancellationReason: 'Motivo incompatible',
      })
      .expect(400);

    // Pausar IN_PROGRESS -> SCHEDULED con nueva scheduledAt limpia startedAt -> 200
    const pausedRes = await http()
      .patch(`/api/maintenance/${taskId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        status: MaintenanceStatus.SCHEDULED,
        scheduledAt: '2026-12-20T12:00:00.000Z',
      })
      .expect(200);
    expect((pausedRes.body as MaintenanceTaskResponseDto).startedAt).toBeNull();
    expect((pausedRes.body as MaintenanceTaskResponseDto).scheduledAt).toBe(
      '2026-12-20T12:00:00.000Z',
    );

    // Cancelar con cancellationReason -> 200 y estado terminal (409 en PATCH posterior)
    const cancelledRes = await http()
      .patch(`/api/maintenance/${taskId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        status: MaintenanceStatus.CANCELLED,
        cancellationReason: 'Equipo dado de baja',
      })
      .expect(200);
    expect(
      (cancelledRes.body as MaintenanceTaskResponseDto).cancelledAt,
    ).not.toBeNull();
    expect(
      (cancelledRes.body as MaintenanceTaskResponseDto).cancellationReason,
    ).toBe('Equipo dado de baja');

    await http()
      .patch(`/api/maintenance/${taskId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: MaintenanceStatus.SCHEDULED })
      .expect(409);
  });

  it('recurrencia automática en COMPLETED con clamping día 31, limpieza de assetId/assignedToId dados de baja y retorno de la tarea completada', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const client = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const mspAdmin = await createDbUser({ fullName: 'Admin' });
    const mspTech = await createDbUser({ fullName: 'Tech Temporal' });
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

    const asset = await createDbAsset({
      organizationId: client.id,
      name: 'NAS Oficina',
      status: AssetStatus.IN_STOCK,
    });

    const token = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    // Crear tarea recurrente MONTHLY el 31 de enero
    const created = await http()
      .post('/api/maintenance')
      .set('Authorization', `Bearer ${token}`)
      .send({
        organizationId: client.id,
        title: 'Respaldo mensual NAS',
        priority: MaintenancePriority.HIGH,
        frequency: MaintenanceFrequency.MONTHLY,
        scheduledAt: '2026-01-31T15:30:00.000Z',
        assignedToId: mspTech.id,
        assetId: asset.id,
      })
      .expect(201);
    const taskId = (created.body as MaintenanceTaskResponseDto).id;

    // Dar de baja lógica el activo vía DELETE /api/assets/:id y desactivar al técnico directamente en DB (para probar limpieza defensiva en recurrencia)
    await http()
      .delete(`/api/assets/${asset.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);

    await dataSource
      .getRepository(Membership)
      .update(
        { userId: mspTech.id, organizationId: msp.id },
        { isActive: false },
      );

    // Completar tarea -> PATCH devuelve la tarea completada, conservando su resumen histórico de asset/assignedTo
    const completedRes = await http()
      .patch(`/api/maintenance/${taskId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        status: MaintenanceStatus.COMPLETED,
        completionNotes: 'Backup verificado',
      })
      .expect(200);

    const completedBody = completedRes.body as MaintenanceTaskResponseDto;
    expect(completedBody.id).toBe(taskId);
    expect(completedBody.status).toBe(MaintenanceStatus.COMPLETED);
    expect(completedBody.completionNotes).toBe('Backup verificado');
    expect(completedBody.completedAt).not.toBeNull();
    expect(completedBody.asset?.id).toBe(asset.id);
    expect(completedBody.assignedTo?.id).toBe(mspTech.id);

    // Nueva tarea sucesora generada en UTC con clamping 2026-02-28T15:30:00.000Z y limpieza de assetId/assignedToId
    const nextTask = await dataSource.getRepository(MaintenanceTask).findOne({
      where: { previousTaskId: taskId },
    });
    expect(nextTask).not.toBeNull();
    expect(nextTask?.code).toBe('MNT-0002');
    expect(nextTask?.status).toBe(MaintenanceStatus.SCHEDULED);
    expect(nextTask?.scheduledAt.toISOString()).toBe(
      '2026-02-28T15:30:00.000Z',
    );
    expect(nextTask?.assetId).toBeNull();
    expect(nextTask?.assignedToId).toBeNull();

    // No puede modificarse una tarea COMPLETED (409)
    await http()
      .patch(`/api/maintenance/${taskId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Inmutable' })
      .expect(409);

    // DELETE de tarea padre COMPLETED funciona sin romper previousTaskId de la sucesora
    await http()
      .delete(`/api/maintenance/${taskId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);

    const successorDetail = await http()
      .get(`/api/maintenance/${nextTask!.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (successorDetail.body as MaintenanceTaskResponseDto).previousTaskId,
    ).toBe(taskId);

    const recurAudit = await dataSource.getRepository(AuditLog).findOne({
      where: { action: 'maintenance.recurred', entityId: nextTask!.id },
    });
    expect(recurAudit).not.toBeNull();
  });

  it('listado con orden scheduledAt ASC, id ASC, filtros, búsqueda escapada y coherencia estricta de ?overdue con isOverdue', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const clientA = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const clientB = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
      status: OrganizationStatus.SUSPENDED,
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

    const token = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    // Pasada SCHEDULED (overdue = true)
    const tOverdue1 = await createDbMaintenanceTask({
      mspId: msp.id,
      organizationId: clientA.id,
      taskNumber: 1,
      title: '100% UPS_Rack',
      status: MaintenanceStatus.SCHEDULED,
      scheduledAt: new Date('2025-01-01T10:00:00.000Z'),
      createdByUserId: mspAdmin.id,
      assignedToId: mspTech.id,
    });
    // Pasada IN_PROGRESS (overdue = true)
    const tOverdue2 = await createDbMaintenanceTask({
      mspId: msp.id,
      organizationId: clientB.id,
      taskNumber: 2,
      title: 'Limpieza Server',
      status: MaintenanceStatus.IN_PROGRESS,
      startedAt: new Date('2025-02-01T09:00:00.000Z'),
      scheduledAt: new Date('2025-02-01T10:00:00.000Z'),
      createdByUserId: mspAdmin.id,
    });
    // Pasada COMPLETED (overdue = false)
    await createDbMaintenanceTask({
      mspId: msp.id,
      organizationId: clientA.id,
      taskNumber: 3,
      title: 'Completada vieja',
      status: MaintenanceStatus.COMPLETED,
      completedAt: new Date('2025-03-01T10:00:00.000Z'),
      scheduledAt: new Date('2025-03-01T10:00:00.000Z'),
      createdByUserId: mspAdmin.id,
    });
    // Futura SCHEDULED (overdue = false)
    const tFuture = await createDbMaintenanceTask({
      mspId: msp.id,
      organizationId: clientA.id,
      taskNumber: 4,
      title: 'Revisión futura',
      status: MaintenanceStatus.SCHEDULED,
      scheduledAt: new Date('2028-01-01T10:00:00.000Z'),
      createdByUserId: mspAdmin.id,
    });

    // Validación estricta de filtros booleanos y exclusión mutua -> 400
    await http()
      .get('/api/maintenance?overdue=yes')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    await http()
      .get('/api/maintenance?unassigned=1')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    await http()
      .get(`/api/maintenance?assignedToId=${mspTech.id}&unassigned=true`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    // Orden ASC (incluye CLIENT SUSPENDED en listado MSP agregado)
    const allRes = await http()
      .get('/api/maintenance')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const allItems = (allRes.body as MaintenanceTaskListResponseDto).items;
    expect(allItems.map((t) => t.taskNumber)).toEqual([1, 2, 3, 4]);

    // ?overdue=true
    const overdueTrue = await http()
      .get('/api/maintenance?overdue=true')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const overdueItems = (overdueTrue.body as MaintenanceTaskListResponseDto)
      .items;
    expect(overdueItems.map((t) => t.id)).toEqual([tOverdue1.id, tOverdue2.id]);
    expect(overdueItems.every((t) => t.isOverdue === true)).toBe(true);

    // ?overdue=false
    const overdueFalse = await http()
      .get('/api/maintenance?overdue=false')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const notOverdueItems = (
      overdueFalse.body as MaintenanceTaskListResponseDto
    ).items;
    expect(notOverdueItems.map((t) => t.taskNumber)).toEqual([3, 4]);
    expect(notOverdueItems.every((t) => t.isOverdue === false)).toBe(true);

    // Búsqueda con escape de '%' y '_' en ILIKE
    const searchEscaped = await http()
      .get(`/api/maintenance?search=${encodeURIComponent('100% UPS_')}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (searchEscaped.body as MaintenanceTaskListResponseDto).items.map(
        (t) => t.id,
      ),
    ).toEqual([tOverdue1.id]);

    // ?unassigned=true y ?assignedToId
    const unassignedRes = await http()
      .get('/api/maintenance?unassigned=true')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (unassignedRes.body as MaintenanceTaskListResponseDto).items.map(
        (t) => t.id,
      ),
    ).toContain(tFuture.id);

    // CLIENT SUSPENDED: lectura permitida, mutaciones 409
    await http()
      .get(`/api/maintenance/${tOverdue2.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    await http()
      .post('/api/maintenance')
      .set('Authorization', `Bearer ${token}`)
      .send({
        organizationId: clientB.id,
        title: 'En suspendida',
        scheduledAt: '2026-12-10T10:00:00.000Z',
      })
      .expect(409);

    await http()
      .patch(`/api/maintenance/${tOverdue2.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'En suspendida' })
      .expect(409);

    await http()
      .delete(`/api/maintenance/${tOverdue2.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);
  });

  it('integración con UsersService (desasignación automática) y OrganizationsService (bloqueo 409 al eliminar organización con tareas activas)', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const client = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const mspAdmin = await createDbUser();
    const tech1 = await createDbUser({ fullName: 'Tech 1' });
    const tech2 = await createDbUser({ fullName: 'Tech 2' });

    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });
    await createDbMembership({
      userId: tech1.id,
      organizationId: msp.id,
      role: Role.MSP_TECHNICIAN,
    });
    await createDbMembership({
      userId: tech2.id,
      organizationId: msp.id,
      role: Role.MSP_TECHNICIAN,
    });

    const mspAdminToken = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    const t1Scheduled = await createDbMaintenanceTask({
      mspId: msp.id,
      organizationId: client.id,
      taskNumber: 1,
      status: MaintenanceStatus.SCHEDULED,
      createdByUserId: tech1.id,
      assignedToId: tech1.id,
    });
    const t1Completed = await createDbMaintenanceTask({
      mspId: msp.id,
      organizationId: client.id,
      taskNumber: 2,
      status: MaintenanceStatus.COMPLETED,
      completedAt: new Date(),
      createdByUserId: tech1.id,
      assignedToId: tech1.id,
    });
    const t2InProgress = await createDbMaintenanceTask({
      mspId: msp.id,
      organizationId: client.id,
      taskNumber: 3,
      status: MaintenanceStatus.IN_PROGRESS,
      startedAt: new Date(),
      createdByUserId: mspAdmin.id,
      assignedToId: tech2.id,
    });

    // Cambio de rol MSP_TECHNICIAN -> MSP_ADMIN manteniendo isActive = true NO desasigna tareas
    await http()
      .patch(`/api/users/${tech1.id}/membership`)
      .set('Authorization', `Bearer ${mspAdminToken}`)
      .send({ organizationId: msp.id, role: Role.MSP_ADMIN })
      .expect(200);

    const stillAssigned = await dataSource
      .getRepository(MaintenanceTask)
      .findOne({ where: { id: t1Scheduled.id } });
    expect(stillAssigned?.assignedToId).toBe(tech1.id);

    // Desactivar membership de tech1 en MSP -> desasigna t1Scheduled (sin alterar status), preserva t1Completed y createdByUserId
    await http()
      .patch(`/api/users/${tech1.id}/membership`)
      .set('Authorization', `Bearer ${mspAdminToken}`)
      .send({ organizationId: msp.id, isActive: false })
      .expect(200);

    const reloadedT1Scheduled = await dataSource
      .getRepository(MaintenanceTask)
      .findOne({ where: { id: t1Scheduled.id } });
    expect(reloadedT1Scheduled?.assignedToId).toBeNull();
    expect(reloadedT1Scheduled?.status).toBe(MaintenanceStatus.SCHEDULED);
    expect(reloadedT1Scheduled?.createdByUserId).toBe(tech1.id);

    const reloadedT1Completed = await dataSource
      .getRepository(MaintenanceTask)
      .findOne({ where: { id: t1Completed.id } });
    expect(reloadedT1Completed?.assignedToId).toBe(tech1.id);

    const auditDeactivated = await dataSource.getRepository(AuditLog).findOne({
      where: {
        action: 'maintenance.unassigned',
        entityId: t1Scheduled.id,
      },
    });
    expect(auditDeactivated?.metadata).toMatchObject({
      code: 'MNT-0001',
      previousAssignedToId: tech1.id,
      reason: 'membership_deactivated',
    });

    // Baja de usuario tech2 -> desasigna t2InProgress sin alterar status
    await http()
      .delete(`/api/users/${tech2.id}?organizationId=${msp.id}`)
      .set('Authorization', `Bearer ${mspAdminToken}`)
      .expect(204);

    const reloadedT2 = await dataSource
      .getRepository(MaintenanceTask)
      .findOne({ where: { id: t2InProgress.id } });
    expect(reloadedT2?.assignedToId).toBeNull();
    expect(reloadedT2?.status).toBe(MaintenanceStatus.IN_PROGRESS);

    const auditDeletedUser = await dataSource.getRepository(AuditLog).findOne({
      where: {
        action: 'maintenance.unassigned',
        entityId: t2InProgress.id,
      },
    });
    expect(auditDeletedUser?.metadata).toMatchObject({
      code: 'MNT-0003',
      previousAssignedToId: tech2.id,
      reason: 'user_deleted',
    });

    // OrganizationsService.remove bloquea con 409 mientras haya tareas no eliminadas
    await http()
      .delete(`/api/organizations/${client.id}`)
      .set('Authorization', `Bearer ${mspAdminToken}`)
      .expect(409);

    // Eliminamos lógicamente las 3 tareas; ahora sí permite eliminar la CLIENT
    for (const task of [t1Scheduled, t1Completed, t2InProgress]) {
      await http()
        .delete(`/api/maintenance/${task.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .expect(204);
    }

    await http()
      .delete(`/api/organizations/${client.id}`)
      .set('Authorization', `Bearer ${mspAdminToken}`)
      .expect(204);
  });
});
