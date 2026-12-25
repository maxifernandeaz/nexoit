import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../src/database/entities/enums.js';
import { MaintenanceTask } from '../src/database/entities/maintenance-task.entity.js';
import { Membership } from '../src/database/entities/membership.entity.js';
import { Organization } from '../src/database/entities/organization.entity.js';
import { Ticket } from '../src/database/entities/ticket.entity.js';
import { User } from '../src/database/entities/user.entity.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import type { DashboardResponseDto } from '../src/modules/dashboard/dto/dashboard-response.dto.js';
import { truncateAll } from './helpers/test-db.js';

function assertDashboardInvariants(body: DashboardResponseDto): void {
  expect(body).not.toHaveProperty('mspId');
  expect(body).not.toHaveProperty('deletedAt');
  expect(Number.isNaN(Date.parse(body.generatedAt))).toBe(false);

  if (body.scope === 'MSP') {
    expect(body.organizationId).toBeNull();
    expect(body.organizations).not.toBeNull();
    expect(body.organizations!.total).toBe(
      body.organizations!.active + body.organizations!.suspended,
    );
  } else {
    expect(body.scope).toBe('CLIENT');
    expect(typeof body.organizationId).toBe('string');
    expect(body.organizations).toBeNull();
  }

  expect(body.assets.total).toBe(
    body.assets.byStatus.ACTIVE +
      body.assets.byStatus.IN_STOCK +
      body.assets.byStatus.IN_MAINTENANCE +
      body.assets.byStatus.RETIRED,
  );
  expect(body.assets.total).toBe(
    body.assets.byCategory.WORKSTATION +
      body.assets.byCategory.LAPTOP +
      body.assets.byCategory.SERVER +
      body.assets.byCategory.NETWORK +
      body.assets.byCategory.PRINTER +
      body.assets.byCategory.PERIPHERAL +
      body.assets.byCategory.MOBILE +
      body.assets.byCategory.OTHER,
  );

  expect(body.tickets.total).toBe(
    body.tickets.byStatus.OPEN +
      body.tickets.byStatus.IN_PROGRESS +
      body.tickets.byStatus.WAITING_CLIENT +
      body.tickets.byStatus.RESOLVED +
      body.tickets.byStatus.CLOSED,
  );
  expect(body.tickets.open).toBe(
    body.tickets.byStatus.OPEN +
      body.tickets.byStatus.IN_PROGRESS +
      body.tickets.byStatus.WAITING_CLIENT,
  );
  expect(body.tickets.open).toBe(
    body.tickets.byPriority.LOW +
      body.tickets.byPriority.MEDIUM +
      body.tickets.byPriority.HIGH +
      body.tickets.byPriority.URGENT,
  );

  expect(body.maintenance.total).toBe(
    body.maintenance.byStatus.SCHEDULED +
      body.maintenance.byStatus.IN_PROGRESS +
      body.maintenance.byStatus.COMPLETED +
      body.maintenance.byStatus.CANCELLED,
  );
  expect(
    body.maintenance.byStatus.SCHEDULED + body.maintenance.byStatus.IN_PROGRESS,
  ).toBe(
    body.maintenance.byPriority.LOW +
      body.maintenance.byPriority.MEDIUM +
      body.maintenance.byPriority.HIGH +
      body.maintenance.byPriority.URGENT,
  );
}

describe('Dashboard Endpoints (e2e)', () => {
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

  function getDashboard(query?: string) {
    const url = query ? `/api/dashboard?${query}` : '/api/dashboard';
    return request(app.getHttpServer()).get(url);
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
        name: params.name ?? 'Asset Test',
        assetTag: null,
        category: params.category ?? AssetCategory.LAPTOP,
        status: params.status ?? AssetStatus.ACTIVE,
        deletedAt: params.deletedAt ?? null,
      }),
    );
  }

  async function createDbTicket(params: {
    mspId: string;
    organizationId: string;
    ticketNumber: number;
    status?: TicketStatus;
    priority?: TicketPriority;
    category?: TicketCategory;
    createdByUserId: string;
    requesterId?: string | null;
    assignedToId?: string | null;
    deletedAt?: Date | null;
  }): Promise<Ticket> {
    const repo = dataSource.getRepository(Ticket);
    const status = params.status ?? TicketStatus.OPEN;
    const now = new Date();
    return repo.save(
      repo.create({
        id: randomUUID(),
        mspId: params.mspId,
        organizationId: params.organizationId,
        ticketNumber: params.ticketNumber,
        code: `TKT-${String(params.ticketNumber).padStart(4, '0')}`,
        title: `Ticket ${params.ticketNumber}`,
        description: 'Descripción de prueba',
        status,
        priority: params.priority ?? TicketPriority.MEDIUM,
        category: params.category ?? TicketCategory.OTHER,
        createdByUserId: params.createdByUserId,
        requesterId: params.requesterId ?? null,
        assignedToId: params.assignedToId ?? null,
        assetId: null,
        resolvedAt:
          status === TicketStatus.RESOLVED || status === TicketStatus.CLOSED
            ? now
            : null,
        closedAt: status === TicketStatus.CLOSED ? now : null,
        deletedAt: params.deletedAt ?? null,
      }),
    );
  }

  async function createDbMaintenanceTask(params: {
    mspId: string;
    organizationId: string;
    taskNumber: number;
    status?: MaintenanceStatus;
    priority?: MaintenancePriority;
    scheduledAt: Date;
    createdByUserId: string;
    assignedToId?: string | null;
    deletedAt?: Date | null;
  }): Promise<MaintenanceTask> {
    const repo = dataSource.getRepository(MaintenanceTask);
    const status = params.status ?? MaintenanceStatus.SCHEDULED;
    const now = new Date();
    return repo.save(
      repo.create({
        id: randomUUID(),
        mspId: params.mspId,
        organizationId: params.organizationId,
        taskNumber: params.taskNumber,
        code: `MNT-${String(params.taskNumber).padStart(4, '0')}`,
        title: `Mantenimiento ${params.taskNumber}`,
        description: null,
        status,
        priority: params.priority ?? MaintenancePriority.MEDIUM,
        frequency: MaintenanceFrequency.NONE,
        scheduledAt: params.scheduledAt,
        startedAt:
          status === MaintenanceStatus.IN_PROGRESS ||
          status === MaintenanceStatus.COMPLETED
            ? now
            : null,
        completedAt: status === MaintenanceStatus.COMPLETED ? now : null,
        cancelledAt: status === MaintenanceStatus.CANCELLED ? now : null,
        completionNotes: null,
        cancellationReason: null,
        createdByUserId: params.createdByUserId,
        assignedToId: params.assignedToId ?? null,
        assetId: null,
        previousTaskId: null,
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

  it('cumple política de pruebas del módulo dashboard (sin *.controller.spec.ts ni *.dto.spec.ts)', () => {
    const dashboardDir = path.resolve(process.cwd(), 'src/modules/dashboard');
    const collectFiles = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const fullPath = path.join(dir, entry.name);
        return entry.isDirectory() ? collectFiles(fullPath) : [fullPath];
      });

    const files = collectFiles(dashboardDir);
    expect(
      files.some(
        (file) =>
          file.endsWith('.controller.spec.ts') || file.endsWith('.dto.spec.ts'),
      ),
    ).toBe(false);
  });

  it('responde 401 sin token y 403 para PLATFORM_ADMIN', async () => {
    await getDashboard().expect(401);

    const platformAdmin = await createDbUser({
      email: 'platform@nexoit.test',
      platformRole: Role.PLATFORM_ADMIN,
    });
    const token = signAccessToken({
      user: platformAdmin,
      org: null,
      role: null,
    });

    await getDashboard().set('Authorization', `Bearer ${token}`).expect(403);

    const audits = await dataSource.getRepository(AuditLog).find({
      where: { action: 'auth.cross_tenant_denied' },
    });
    expect(audits).toHaveLength(0);
  });

  it('MSP sin clientes devuelve todos los contadores en 0 y cumple invariantes', async () => {
    const msp = await createDbOrganization({
      name: 'MSP Vacía',
      type: OrganizationType.MSP,
    });
    const mspAdmin = await createDbUser({ email: 'empty@msp.test' });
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

    const res = await getDashboard()
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const body = res.body as DashboardResponseDto;

    assertDashboardInvariants(body);
    expect(body.scope).toBe('MSP');
    expect(body.organizationId).toBeNull();
    expect(body.organizations).toEqual({ total: 0, active: 0, suspended: 0 });
    expect(body.assets).toEqual({
      total: 0,
      unassigned: 0,
      byStatus: {
        ACTIVE: 0,
        IN_STOCK: 0,
        IN_MAINTENANCE: 0,
        RETIRED: 0,
      },
      byCategory: {
        WORKSTATION: 0,
        LAPTOP: 0,
        SERVER: 0,
        NETWORK: 0,
        PRINTER: 0,
        PERIPHERAL: 0,
        MOBILE: 0,
        OTHER: 0,
      },
    });
    expect(body.tickets).toEqual({
      total: 0,
      open: 0,
      unassigned: 0,
      byStatus: {
        OPEN: 0,
        IN_PROGRESS: 0,
        WAITING_CLIENT: 0,
        RESOLVED: 0,
        CLOSED: 0,
      },
      byPriority: {
        LOW: 0,
        MEDIUM: 0,
        HIGH: 0,
        URGENT: 0,
      },
    });
    expect(body.maintenance).toEqual({
      total: 0,
      overdue: 0,
      upcoming7d: 0,
      unassigned: 0,
      byStatus: {
        SCHEDULED: 0,
        IN_PROGRESS: 0,
        COMPLETED: 0,
        CANCELLED: 0,
      },
      byPriority: {
        LOW: 0,
        MEDIUM: 0,
        HIGH: 0,
        URGENT: 0,
      },
    });
  });

  it('agregación MSP multi-cliente, filtro ?organizationId, aislamiento cross-tenant, sesiones CLIENT y CLIENT_USER', async () => {
    const msp1 = await createDbOrganization({
      name: 'MSP Uno',
      type: OrganizationType.MSP,
    });
    const msp2 = await createDbOrganization({
      name: 'MSP Dos',
      type: OrganizationType.MSP,
    });

    const clientActive = await createDbOrganization({
      name: 'Cliente Activo',
      type: OrganizationType.CLIENT,
      status: OrganizationStatus.ACTIVE,
      mspId: msp1.id,
    });
    const clientSuspended = await createDbOrganization({
      name: 'Cliente Suspendido',
      type: OrganizationType.CLIENT,
      status: OrganizationStatus.SUSPENDED,
      mspId: msp1.id,
    });
    const clientDeleted = await createDbOrganization({
      name: 'Cliente Eliminado',
      type: OrganizationType.CLIENT,
      status: OrganizationStatus.ACTIVE,
      mspId: msp1.id,
      deletedAt: new Date('2026-11-01T00:00:00.000Z'),
    });
    const clientOtherMsp = await createDbOrganization({
      name: 'Cliente Otra MSP',
      type: OrganizationType.CLIENT,
      status: OrganizationStatus.ACTIVE,
      mspId: msp2.id,
    });

    const msp1Admin = await createDbUser({ email: 'admin@msp1.test' });
    const msp1Tech = await createDbUser({ email: 'tech@msp1.test' });
    const clientAdmin = await createDbUser({ email: 'cadmin@c1.test' });
    const clientUser1 = await createDbUser({ email: 'cuser1@c1.test' });
    const clientUser2 = await createDbUser({ email: 'cuser2@c1.test' });
    const msp2Admin = await createDbUser({ email: 'admin@msp2.test' });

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
      userId: clientAdmin.id,
      organizationId: clientActive.id,
      role: Role.CLIENT_ADMIN,
    });
    await createDbMembership({
      userId: clientUser1.id,
      organizationId: clientActive.id,
      role: Role.CLIENT_USER,
    });
    await createDbMembership({
      userId: clientUser2.id,
      organizationId: clientActive.id,
      role: Role.CLIENT_USER,
    });
    await createDbMembership({
      userId: msp2Admin.id,
      organizationId: msp2.id,
      role: Role.MSP_ADMIN,
    });

    // === Activos en clientActive (6 válidos + 1 soft-deleted) ===
    // unassigned debe incluir ACTIVE/IN_STOCK/IN_MAINTENANCE sin usuario (3), excluyendo RETIRED sin usuario (1) y asignados (2)
    await createDbAsset({
      organizationId: clientActive.id,
      status: AssetStatus.ACTIVE,
      category: AssetCategory.WORKSTATION,
      assignedUserId: clientUser1.id,
    });
    await createDbAsset({
      organizationId: clientActive.id,
      status: AssetStatus.ACTIVE,
      category: AssetCategory.LAPTOP,
      assignedUserId: null, // unassigned #1
    });
    await createDbAsset({
      organizationId: clientActive.id,
      status: AssetStatus.IN_STOCK,
      category: AssetCategory.SERVER,
      assignedUserId: null, // unassigned #2
    });
    await createDbAsset({
      organizationId: clientActive.id,
      status: AssetStatus.IN_MAINTENANCE,
      category: AssetCategory.NETWORK,
      assignedUserId: null, // unassigned #3
    });
    await createDbAsset({
      organizationId: clientActive.id,
      status: AssetStatus.RETIRED,
      category: AssetCategory.PRINTER,
      assignedUserId: null, // NO cuenta como unassigned por ser RETIRED
    });
    await createDbAsset({
      organizationId: clientActive.id,
      status: AssetStatus.ACTIVE,
      category: AssetCategory.PERIPHERAL,
      assignedUserId: clientUser2.id,
    });
    await createDbAsset({
      organizationId: clientActive.id,
      status: AssetStatus.ACTIVE,
      category: AssetCategory.MOBILE,
      deletedAt: new Date(), // excluido por soft-delete
    });

    // === Activos en clientSuspended (2 válidos) ===
    await createDbAsset({
      organizationId: clientSuspended.id,
      status: AssetStatus.IN_STOCK,
      category: AssetCategory.MOBILE,
      assignedUserId: null, // unassigned #4 en MSP
    });
    await createDbAsset({
      organizationId: clientSuspended.id,
      status: AssetStatus.RETIRED,
      category: AssetCategory.OTHER,
      assignedUserId: null,
    });

    // === Activos en clientDeleted y clientOtherMsp (no deben sumar en msp1) ===
    await createDbAsset({
      organizationId: clientDeleted.id,
      status: AssetStatus.ACTIVE,
      category: AssetCategory.SERVER,
    });
    await createDbAsset({
      organizationId: clientOtherMsp.id,
      status: AssetStatus.ACTIVE,
      category: AssetCategory.SERVER,
    });

    // === Tickets en clientActive (5 válidos + 1 soft-deleted) ===
    // t1: OPEN, HIGH, requester=clientUser1, unassigned
    await createDbTicket({
      mspId: msp1.id,
      organizationId: clientActive.id,
      ticketNumber: 1,
      status: TicketStatus.OPEN,
      priority: TicketPriority.HIGH,
      createdByUserId: clientUser1.id,
      requesterId: clientUser1.id,
      assignedToId: null,
    });
    // t2: IN_PROGRESS, URGENT, requester=clientUser1, assigned=msp1Tech
    await createDbTicket({
      mspId: msp1.id,
      organizationId: clientActive.id,
      ticketNumber: 2,
      status: TicketStatus.IN_PROGRESS,
      priority: TicketPriority.URGENT,
      createdByUserId: clientUser1.id,
      requesterId: clientUser1.id,
      assignedToId: msp1Tech.id,
    });
    // t3: WAITING_CLIENT, LOW, requester=clientUser2, unassigned
    await createDbTicket({
      mspId: msp1.id,
      organizationId: clientActive.id,
      ticketNumber: 3,
      status: TicketStatus.WAITING_CLIENT,
      priority: TicketPriority.LOW,
      createdByUserId: clientUser2.id,
      requesterId: clientUser2.id,
      assignedToId: null,
    });
    // t4: RESOLVED, URGENT, requester=null, unassigned -> NO suma en open, unassigned ni byPriority
    await createDbTicket({
      mspId: msp1.id,
      organizationId: clientActive.id,
      ticketNumber: 4,
      status: TicketStatus.RESOLVED,
      priority: TicketPriority.URGENT,
      createdByUserId: msp1Admin.id,
      requesterId: null,
      assignedToId: null,
    });
    // t5: CLOSED, MEDIUM, requester=clientUser1, assigned=msp1Tech -> NO suma en open ni byPriority
    await createDbTicket({
      mspId: msp1.id,
      organizationId: clientActive.id,
      ticketNumber: 5,
      status: TicketStatus.CLOSED,
      priority: TicketPriority.MEDIUM,
      createdByUserId: clientUser1.id,
      requesterId: clientUser1.id,
      assignedToId: msp1Tech.id,
    });
    // t6: soft-deleted -> excluido
    await createDbTicket({
      mspId: msp1.id,
      organizationId: clientActive.id,
      ticketNumber: 6,
      status: TicketStatus.OPEN,
      priority: TicketPriority.URGENT,
      createdByUserId: clientUser1.id,
      requesterId: clientUser1.id,
      deletedAt: new Date(),
    });

    // === Tickets en clientSuspended (1 válido) ===
    await createDbTicket({
      mspId: msp1.id,
      organizationId: clientSuspended.id,
      ticketNumber: 7,
      status: TicketStatus.OPEN,
      priority: TicketPriority.MEDIUM,
      createdByUserId: msp1Admin.id,
      requesterId: null,
      assignedToId: null,
    });

    // === Tickets en clientDeleted y clientOtherMsp ===
    await createDbTicket({
      mspId: msp1.id,
      organizationId: clientDeleted.id,
      ticketNumber: 8,
      status: TicketStatus.OPEN,
      priority: TicketPriority.URGENT,
      createdByUserId: msp1Admin.id,
    });
    await createDbTicket({
      mspId: msp2.id,
      organizationId: clientOtherMsp.id,
      ticketNumber: 1,
      status: TicketStatus.OPEN,
      priority: TicketPriority.URGENT,
      createdByUserId: msp2Admin.id,
    });

    // === Mantenimiento en clientActive (6 válidos + 1 soft-deleted) ===
    const baseTime = Date.now();
    const hourMs = 60 * 60 * 1000;
    const dayMs = 24 * hourMs;

    // m1: SCHEDULED, HIGH, overdue (scheduledAt < now), unassigned
    await createDbMaintenanceTask({
      mspId: msp1.id,
      organizationId: clientActive.id,
      taskNumber: 1,
      status: MaintenanceStatus.SCHEDULED,
      priority: MaintenancePriority.HIGH,
      scheduledAt: new Date(baseTime - 60_000),
      createdByUserId: msp1Admin.id,
      assignedToId: null,
    });
    // m2: IN_PROGRESS, URGENT, overdue, assigned
    await createDbMaintenanceTask({
      mspId: msp1.id,
      organizationId: clientActive.id,
      taskNumber: 2,
      status: MaintenanceStatus.IN_PROGRESS,
      priority: MaintenancePriority.URGENT,
      scheduledAt: new Date(baseTime - 2 * hourMs),
      createdByUserId: msp1Admin.id,
      assignedToId: msp1Tech.id,
    });
    // m3: SCHEDULED, MEDIUM, upcoming7d (within 7d), unassigned
    await createDbMaintenanceTask({
      mspId: msp1.id,
      organizationId: clientActive.id,
      taskNumber: 3,
      status: MaintenanceStatus.SCHEDULED,
      priority: MaintenancePriority.MEDIUM,
      scheduledAt: new Date(baseTime + 6 * dayMs + 23 * hourMs),
      createdByUserId: msp1Admin.id,
      assignedToId: null,
    });
    // m4: SCHEDULED, LOW, beyond 7d (+7d + 1h), assigned -> NO overdue, NO upcoming7d, sí SCHEDULED y byPriority.LOW
    await createDbMaintenanceTask({
      mspId: msp1.id,
      organizationId: clientActive.id,
      taskNumber: 4,
      status: MaintenanceStatus.SCHEDULED,
      priority: MaintenancePriority.LOW,
      scheduledAt: new Date(baseTime + 7 * dayMs + hourMs),
      createdByUserId: msp1Admin.id,
      assignedToId: msp1Tech.id,
    });
    // m5: COMPLETED, HIGH, en el pasado, unassigned -> NO overdue, NO upcoming7d, NO unassigned, NO byPriority
    await createDbMaintenanceTask({
      mspId: msp1.id,
      organizationId: clientActive.id,
      taskNumber: 5,
      status: MaintenanceStatus.COMPLETED,
      priority: MaintenancePriority.HIGH,
      scheduledAt: new Date(baseTime - dayMs),
      createdByUserId: msp1Admin.id,
      assignedToId: null,
    });
    // m6: CANCELLED, URGENT, en el pasado -> NO overdue, NO upcoming7d, NO unassigned, NO byPriority
    await createDbMaintenanceTask({
      mspId: msp1.id,
      organizationId: clientActive.id,
      taskNumber: 6,
      status: MaintenanceStatus.CANCELLED,
      priority: MaintenancePriority.URGENT,
      scheduledAt: new Date(baseTime - dayMs),
      createdByUserId: msp1Admin.id,
      assignedToId: msp1Tech.id,
    });
    // m7: soft-deleted -> excluido
    await createDbMaintenanceTask({
      mspId: msp1.id,
      organizationId: clientActive.id,
      taskNumber: 7,
      status: MaintenanceStatus.SCHEDULED,
      priority: MaintenancePriority.URGENT,
      scheduledAt: new Date(baseTime - dayMs),
      createdByUserId: msp1Admin.id,
      deletedAt: new Date(),
    });

    // === Mantenimiento en clientSuspended (2 válidos) ===
    // m8: SCHEDULED, MEDIUM, upcoming7d (now + 2d), assigned
    await createDbMaintenanceTask({
      mspId: msp1.id,
      organizationId: clientSuspended.id,
      taskNumber: 8,
      status: MaintenanceStatus.SCHEDULED,
      priority: MaintenancePriority.MEDIUM,
      scheduledAt: new Date(baseTime + 2 * dayMs),
      createdByUserId: msp1Admin.id,
      assignedToId: msp1Tech.id,
    });
    // m9: IN_PROGRESS, LOW, future (+2d), unassigned -> NO upcoming7d porque no es SCHEDULED
    await createDbMaintenanceTask({
      mspId: msp1.id,
      organizationId: clientSuspended.id,
      taskNumber: 9,
      status: MaintenanceStatus.IN_PROGRESS,
      priority: MaintenancePriority.LOW,
      scheduledAt: new Date(baseTime + 2 * dayMs),
      createdByUserId: msp1Admin.id,
      assignedToId: null,
    });

    // === Mantenimiento en clientDeleted y clientOtherMsp ===
    await createDbMaintenanceTask({
      mspId: msp1.id,
      organizationId: clientDeleted.id,
      taskNumber: 10,
      status: MaintenanceStatus.SCHEDULED,
      priority: MaintenancePriority.URGENT,
      scheduledAt: new Date(baseTime - dayMs),
      createdByUserId: msp1Admin.id,
    });
    await createDbMaintenanceTask({
      mspId: msp2.id,
      organizationId: clientOtherMsp.id,
      taskNumber: 1,
      status: MaintenanceStatus.SCHEDULED,
      priority: MaintenancePriority.URGENT,
      scheduledAt: new Date(baseTime - dayMs),
      createdByUserId: msp2Admin.id,
    });

    // 1. Sesión MSP agregada (MSP_ADMIN y MSP_TECHNICIAN)
    const mspAdminToken = signAccessToken({
      user: msp1Admin,
      org: msp1,
      role: Role.MSP_ADMIN,
    });
    const mspTechToken = signAccessToken({
      user: msp1Tech,
      org: msp1,
      role: Role.MSP_TECHNICIAN,
    });

    for (const token of [mspAdminToken, mspTechToken]) {
      const res = await getDashboard()
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const body = res.body as DashboardResponseDto;
      assertDashboardInvariants(body);

      expect(body.scope).toBe('MSP');
      expect(body.organizationId).toBeNull();
      expect(body.organizations).toEqual({
        total: 2,
        active: 1,
        suspended: 1,
      });
      expect(body.assets).toEqual({
        total: 8,
        unassigned: 4,
        byStatus: {
          ACTIVE: 3,
          IN_STOCK: 2,
          IN_MAINTENANCE: 1,
          RETIRED: 2,
        },
        byCategory: {
          WORKSTATION: 1,
          LAPTOP: 1,
          SERVER: 1,
          NETWORK: 1,
          PRINTER: 1,
          PERIPHERAL: 1,
          MOBILE: 1,
          OTHER: 1,
        },
      });
      expect(body.tickets).toEqual({
        total: 6,
        open: 4,
        unassigned: 3,
        byStatus: {
          OPEN: 2,
          IN_PROGRESS: 1,
          WAITING_CLIENT: 1,
          RESOLVED: 1,
          CLOSED: 1,
        },
        byPriority: {
          LOW: 1,
          MEDIUM: 1,
          HIGH: 1,
          URGENT: 1,
        },
      });
      expect(body.maintenance).toEqual({
        total: 8,
        overdue: 2,
        upcoming7d: 2,
        unassigned: 3,
        byStatus: {
          SCHEDULED: 4,
          IN_PROGRESS: 2,
          COMPLETED: 1,
          CANCELLED: 1,
        },
        byPriority: {
          LOW: 2,
          MEDIUM: 2,
          HIGH: 1,
          URGENT: 1,
        },
      });
    }

    // 2. Filtro ?organizationId en sesión MSP sobre CLIENT ACTIVE y CLIENT SUSPENDED
    const mspFilterActiveRes = await getDashboard(
      `organizationId=${clientActive.id}`,
    )
      .set('Authorization', `Bearer ${mspAdminToken}`)
      .expect(200);
    const mspFilterActive = mspFilterActiveRes.body as DashboardResponseDto;
    assertDashboardInvariants(mspFilterActive);
    expect(mspFilterActive.scope).toBe('CLIENT');
    expect(mspFilterActive.organizationId).toBe(clientActive.id);
    expect(mspFilterActive.organizations).toBeNull();
    expect(mspFilterActive.assets.total).toBe(6);
    expect(mspFilterActive.assets.unassigned).toBe(3);
    expect(mspFilterActive.tickets.total).toBe(5);
    expect(mspFilterActive.tickets.open).toBe(3);
    expect(mspFilterActive.tickets.unassigned).toBe(2);
    expect(mspFilterActive.maintenance.total).toBe(6);
    expect(mspFilterActive.maintenance.overdue).toBe(2);
    expect(mspFilterActive.maintenance.upcoming7d).toBe(1);

    const mspFilterSuspendedRes = await getDashboard(
      `organizationId=${clientSuspended.id}`,
    )
      .set('Authorization', `Bearer ${mspTechToken}`)
      .expect(200);
    const mspFilterSuspended =
      mspFilterSuspendedRes.body as DashboardResponseDto;
    assertDashboardInvariants(mspFilterSuspended);
    expect(mspFilterSuspended.scope).toBe('CLIENT');
    expect(mspFilterSuspended.organizationId).toBe(clientSuspended.id);
    expect(mspFilterSuspended.organizations).toBeNull();
    expect(mspFilterSuspended.assets.total).toBe(2);
    expect(mspFilterSuspended.assets.unassigned).toBe(1);
    expect(mspFilterSuspended.tickets.total).toBe(1);
    expect(mspFilterSuspended.tickets.open).toBe(1);
    expect(mspFilterSuspended.maintenance.total).toBe(2);
    expect(mspFilterSuspended.maintenance.overdue).toBe(0);
    expect(mspFilterSuspended.maintenance.upcoming7d).toBe(1);
    expect(mspFilterSuspended.maintenance.unassigned).toBe(1);

    // 3. Validaciones de ?organizationId en sesión MSP: 400 inválido, 404 sin auditoría (inexistente/eliminado), 404 con auditoría (otra MSP o MSP propia)
    await getDashboard('organizationId=not-a-uuid')
      .set('Authorization', `Bearer ${mspAdminToken}`)
      .expect(400);

    const missingUuid = randomUUID();
    await getDashboard(`organizationId=${missingUuid}`)
      .set('Authorization', `Bearer ${mspAdminToken}`)
      .expect(404);
    await getDashboard(`organizationId=${clientDeleted.id}`)
      .set('Authorization', `Bearer ${mspAdminToken}`)
      .expect(404);

    let crossTenantLogs = await dataSource.getRepository(AuditLog).find({
      where: { action: 'auth.cross_tenant_denied' },
    });
    expect(crossTenantLogs).toHaveLength(0);

    await getDashboard(`organizationId=${clientOtherMsp.id}`)
      .set('Authorization', `Bearer ${mspAdminToken}`)
      .expect(404);
    await getDashboard(`organizationId=${msp1.id}`)
      .set('Authorization', `Bearer ${mspTechToken}`)
      .expect(404);

    crossTenantLogs = await dataSource.getRepository(AuditLog).find({
      where: { action: 'auth.cross_tenant_denied' },
    });
    expect(crossTenantLogs).toHaveLength(2);
    expect(crossTenantLogs.map((l) => l.entityId).sort()).toEqual(
      [clientOtherMsp.id, msp1.id].sort(),
    );

    // 4. Sesión CLIENT para MSP_ADMIN, MSP_TECHNICIAN, CLIENT_ADMIN y CLIENT_USER
    const mspAdminClientToken = signAccessToken({
      user: msp1Admin,
      org: clientActive,
      role: Role.MSP_ADMIN,
    });
    const mspTechClientToken = signAccessToken({
      user: msp1Tech,
      org: clientActive,
      role: Role.MSP_TECHNICIAN,
    });
    const clientAdminToken = signAccessToken({
      user: clientAdmin,
      org: clientActive,
      role: Role.CLIENT_ADMIN,
    });
    const clientUser1Token = signAccessToken({
      user: clientUser1,
      org: clientActive,
      role: Role.CLIENT_USER,
    });

    for (const token of [
      mspAdminClientToken,
      mspTechClientToken,
      clientAdminToken,
    ]) {
      const res = await getDashboard()
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const body = res.body as DashboardResponseDto;
      assertDashboardInvariants(body);

      expect(body.scope).toBe('CLIENT');
      expect(body.organizationId).toBe(clientActive.id);
      expect(body.organizations).toBeNull();
      expect(body.assets.total).toBe(6);
      expect(body.tickets).toEqual({
        total: 5,
        open: 3,
        unassigned: 2,
        byStatus: {
          OPEN: 1,
          IN_PROGRESS: 1,
          WAITING_CLIENT: 1,
          RESOLVED: 1,
          CLOSED: 1,
        },
        byPriority: {
          LOW: 1,
          MEDIUM: 0,
          HIGH: 1,
          URGENT: 1,
        },
      });
      expect(body.maintenance.total).toBe(6);
    }

    // Enviar ?organizationId igual a auth.orgId en sesión CLIENT responde 200
    const sameOrgClientRes = await getDashboard(
      `organizationId=${clientActive.id}`,
    )
      .set('Authorization', `Bearer ${clientAdminToken}`)
      .expect(200);
    assertDashboardInvariants(sameOrgClientRes.body as DashboardResponseDto);

    // CLIENT_USER ve activos y mantenimiento de su CLIENT, pero tickets filtrados estrictamente a requesterId === clientUser1.id (t1, t2, t5; excluye t3 de clientUser2 y t4 con requesterId=null)
    const clientUserRes = await getDashboard()
      .set('Authorization', `Bearer ${clientUser1Token}`)
      .expect(200);
    const clientUserBody = clientUserRes.body as DashboardResponseDto;
    assertDashboardInvariants(clientUserBody);

    expect(clientUserBody.scope).toBe('CLIENT');
    expect(clientUserBody.organizationId).toBe(clientActive.id);
    expect(clientUserBody.organizations).toBeNull();
    expect(clientUserBody.assets).toEqual(mspFilterActive.assets);
    expect(clientUserBody.maintenance).toEqual(mspFilterActive.maintenance);
    expect(clientUserBody.tickets).toEqual({
      total: 3,
      open: 2,
      unassigned: 1,
      byStatus: {
        OPEN: 1,
        IN_PROGRESS: 1,
        WAITING_CLIENT: 0,
        RESOLVED: 0,
        CLOSED: 1,
      },
      byPriority: {
        LOW: 0,
        MEDIUM: 0,
        HIGH: 1,
        URGENT: 1,
      },
    });

    // Sesión CLIENT rechaza cualquier ?organizationId distinto de auth.orgId (mspId propio, CLIENT hermana, otra MSP) con 404 + auth.cross_tenant_denied
    await getDashboard(`organizationId=${msp1.id}`)
      .set('Authorization', `Bearer ${mspAdminClientToken}`)
      .expect(404);
    await getDashboard(`organizationId=${clientSuspended.id}`)
      .set('Authorization', `Bearer ${clientAdminToken}`)
      .expect(404);
    await getDashboard(`organizationId=${clientOtherMsp.id}`)
      .set('Authorization', `Bearer ${clientUser1Token}`)
      .expect(404);

    const clientCrossTenantLogs = await dataSource
      .getRepository(AuditLog)
      .find({
        where: {
          action: 'auth.cross_tenant_denied',
          organizationId: clientActive.id,
        },
      });
    expect(clientCrossTenantLogs).toHaveLength(3);
    for (const log of clientCrossTenantLogs) {
      expect(log.entityType).toBe('Organization');
      expect(log.organizationId).toBe(clientActive.id);
    }
  });
});
