import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
  TicketCategory,
  TicketStatus,
} from '../src/database/entities/enums.js';
import { Membership } from '../src/database/entities/membership.entity.js';
import { Organization } from '../src/database/entities/organization.entity.js';
import { Ticket } from '../src/database/entities/ticket.entity.js';
import { User } from '../src/database/entities/user.entity.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import type { TicketResponseDto } from '../src/modules/tickets/dto/ticket-response.dto.js';
import { CSRF_HEADERS } from './helpers/csrf.js';
import { truncateAll } from './helpers/test-db.js';

describe('Tickets Endpoints (e2e) - Concurrencia', () => {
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
      post: (urlPath: string) => request(server).post(urlPath).set(CSRF_HEADERS),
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

  async function createDbTicket(params: {
    mspId: string;
    organizationId: string;
    ticketNumber: number;
    createdByUserId: string;
    assignedToId?: string | null;
    status?: TicketStatus;
  }): Promise<Ticket> {
    const repo = dataSource.getRepository(Ticket);
    return repo.save(
      repo.create({
        id: randomUUID(),
        mspId: params.mspId,
        organizationId: params.organizationId,
        ticketNumber: params.ticketNumber,
        code: `TKT-${String(params.ticketNumber).padStart(4, '0')}`,
        title: `Ticket Race ${params.ticketNumber}`,
        description: 'Prueba de concurrencia',
        status: params.status ?? TicketStatus.OPEN,
        category: TicketCategory.OTHER,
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

  it('creación concurrente de tickets en la misma MSP genera numeración secuencial sin colisiones de ticketNumber/code', async () => {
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
            .post('/api/tickets')
            .set('Authorization', `Bearer ${token}`)
            .send({
              organizationId,
              title: `Ticket concurrente ${idx + 1}`,
              description: 'Validar serialización por org:mspId',
              category: TicketCategory.SOFTWARE,
            }),
      ),
    );

    expect(responses.every((res) => res.status === 201)).toBe(true);

    const createdNumbers = responses
      .map((res) => (res.body as TicketResponseDto).ticketNumber)
      .sort((a, b) => a - b);
    expect(createdNumbers).toEqual([1, 2, 3, 4, 5]);

    const createdCodes = responses
      .map((res) => (res.body as TicketResponseDto).code)
      .sort();
    expect(createdCodes).toEqual([
      'TKT-0001',
      'TKT-0002',
      'TKT-0003',
      'TKT-0004',
      'TKT-0005',
    ]);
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

    const existingTicket = await createDbTicket({
      mspId: msp.id,
      organizationId: client.id,
      ticketNumber: 1,
      createdByUserId: mspAdmin.id,
      assignedToId: null,
    });

    const token = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    const [patchTicketRes, createTicketRes, deactivateRes] = await Promise.all([
      http()
        .patch(`/api/tickets/${existingTicket.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          status: TicketStatus.IN_PROGRESS,
          assignedToId: mspTech.id,
        }),
      http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: client.id,
          title: 'Ticket asignación concurrente',
          description: 'Carrera con desactivación',
          category: TicketCategory.ACCESS,
          assignedToId: mspTech.id,
        }),
      http()
        .patch(`/api/users/${mspTech.id}/membership`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          isActive: false,
        }),
    ]);

    expect([200, 400]).toContain(patchTicketRes.status);
    expect([201, 400]).toContain(createTicketRes.status);
    expect(deactivateRes.status).toBe(200);

    const membership = await dataSource.getRepository(Membership).findOne({
      where: { userId: mspTech.id, organizationId: msp.id },
    });
    expect(membership?.isActive).toBe(false);

    const orphanedAssigned = await dataSource.getRepository(Ticket).find({
      where: { assignedToId: mspTech.id },
      withDeleted: false,
    });
    expect(orphanedAssigned).toHaveLength(0);
  });

  it('PATCH concurrente sobre ticket asignado y baja de técnico (DELETE /api/users/:id) evita deadlocks y nunca deja assignedToId apuntando a técnico eliminado', async () => {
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

    const assignedTicket = await createDbTicket({
      mspId: msp.id,
      organizationId: client.id,
      ticketNumber: 1,
      createdByUserId: mspAdmin.id,
      assignedToId: mspTech.id,
      status: TicketStatus.IN_PROGRESS,
    });

    const token = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    const [patchRes, createRes, deleteTechRes] = await Promise.all([
      http()
        .patch(`/api/tickets/${assignedTicket.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Título actualizado en carrera' }),
      http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: client.id,
          title: 'Ticket nuevo asignado',
          description: 'Carrera con baja de técnico',
          category: TicketCategory.HARDWARE,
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

    const reloadedTicket = await dataSource.getRepository(Ticket).findOne({
      where: { id: assignedTicket.id },
    });
    expect(reloadedTicket?.title).toBe('Título actualizado en carrera');
    expect(reloadedTicket?.assignedToId).toBeNull();

    const orphanedAssigned = await dataSource.getRepository(Ticket).find({
      where: { assignedToId: mspTech.id },
      withDeleted: false,
    });
    expect(orphanedAssigned).toHaveLength(0);
  });

  it('creación concurrente de ticket con baja de CLIENT (DELETE /api/organizations/:id) mantiene invariante sin tickets huérfanos', async () => {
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

    const [createTicketRes, deleteOrgRes] = await Promise.all([
      http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: client.id,
          title: 'Ticket vs Baja CLIENT',
          description: 'Validar serialización org:clientId',
          category: TicketCategory.OTHER,
        }),
      http()
        .delete(`/api/organizations/${client.id}`)
        .set('Authorization', `Bearer ${token}`),
    ]);

    const reloadedClient = await dataSource.getRepository(Organization).findOne({
      where: { id: client.id },
      withDeleted: true,
    });
    const activeTicketsCount = await dataSource.getRepository(Ticket).count({
      where: { organizationId: client.id },
      withDeleted: false,
    });

    if (deleteOrgRes.status === 204) {
      expect(createTicketRes.status).toBe(404);
      expect(reloadedClient?.deletedAt).not.toBeNull();
      expect(activeTicketsCount).toBe(0);
    } else {
      expect(deleteOrgRes.status).toBe(409);
      expect(createTicketRes.status).toBe(201);
      expect(reloadedClient?.deletedAt).toBeNull();
      expect(activeTicketsCount).toBe(1);
    }
  });
});
