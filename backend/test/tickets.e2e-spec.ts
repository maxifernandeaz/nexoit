import { randomUUID } from 'node:crypto';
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
  OrganizationStatus,
  OrganizationType,
  Role,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../src/database/entities/enums.js';
import { Membership } from '../src/database/entities/membership.entity.js';
import { Organization } from '../src/database/entities/organization.entity.js';
import { TicketComment } from '../src/database/entities/ticket-comment.entity.js';
import { Ticket } from '../src/database/entities/ticket.entity.js';
import { User } from '../src/database/entities/user.entity.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import type {
  TicketCommentListResponseDto,
  TicketCommentResponseDto,
} from '../src/modules/tickets/dto/ticket-comment-response.dto.js';
import type {
  TicketListResponseDto,
  TicketResponseDto,
} from '../src/modules/tickets/dto/ticket-response.dto.js';
import { CSRF_HEADERS } from './helpers/csrf.js';
import { truncateAll } from './helpers/test-db.js';

describe('Tickets Endpoints (e2e)', () => {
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
        name: params.name ?? 'Asset Test',
        assetTag: params.assetTag ?? null,
        category: params.category ?? AssetCategory.LAPTOP,
        status: params.status ?? AssetStatus.IN_STOCK,
        deletedAt: params.deletedAt ?? null,
      }),
    );
  }

  async function createDbTicket(params: {
    mspId: string;
    organizationId: string;
    ticketNumber: number;
    code?: string;
    title?: string;
    description?: string;
    status?: TicketStatus;
    priority?: TicketPriority;
    category?: TicketCategory;
    createdByUserId: string;
    requesterId?: string | null;
    assignedToId?: string | null;
    assetId?: string | null;
    resolvedAt?: Date | null;
    closedAt?: Date | null;
    createdAt?: Date;
    deletedAt?: Date | null;
  }): Promise<Ticket> {
    const repo = dataSource.getRepository(Ticket);
    const id = randomUUID();
    return repo.save(
      repo.create({
        id,
        mspId: params.mspId,
        organizationId: params.organizationId,
        ticketNumber: params.ticketNumber,
        code:
          params.code ?? `TKT-${String(params.ticketNumber).padStart(4, '0')}`,
        title: params.title ?? `Ticket ${params.ticketNumber}`,
        description: params.description ?? 'Descripción de prueba',
        status: params.status ?? TicketStatus.OPEN,
        priority: params.priority ?? TicketPriority.MEDIUM,
        category: params.category ?? TicketCategory.OTHER,
        createdByUserId: params.createdByUserId,
        requesterId: params.requesterId ?? null,
        assignedToId: params.assignedToId ?? null,
        assetId: params.assetId ?? null,
        resolvedAt: params.resolvedAt ?? null,
        closedAt: params.closedAt ?? null,
        deletedAt: params.deletedAt ?? null,
        ...(params.createdAt ? { createdAt: params.createdAt } : {}),
      }),
    );
  }

  function signAccessToken(params: {
    user: User;
    org?: Organization | null;
    role?: Role | null;
  }): string {
    return tokenService.generateAccessToken({
      userId: params.user.id,
      orgId: params.org ? params.org.id : null,
      mspId: params.org
        ? params.org.type === OrganizationType.MSP
          ? params.org.id
          : params.org.mspId
        : null,
      role: params.role ?? null,
      platformRole: params.user.platformRole,
      sessionVersion: params.user.sessionVersion,
    });
  }

  async function setupTenantFixture() {
    const msp = await createDbOrganization({
      name: 'MSP Principal',
      slug: 'msp-principal',
      type: OrganizationType.MSP,
    });
    const clientA = await createDbOrganization({
      name: 'Cliente Alfa',
      slug: 'cliente-alfa',
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const clientB = await createDbOrganization({
      name: 'Cliente Beta',
      slug: 'cliente-beta',
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });

    const mspAdmin = await createDbUser({
      fullName: 'MSP Admin',
      email: 'msp-admin@nexoit.test',
    });
    const mspTech = await createDbUser({
      fullName: 'MSP Tech',
      email: 'msp-tech@nexoit.test',
    });
    const clientAdmin = await createDbUser({
      fullName: 'Client Admin',
      email: 'client-admin@alfa.test',
    });
    const clientUser = await createDbUser({
      fullName: 'Client User',
      email: 'client-user@alfa.test',
    });
    const clientUser2 = await createDbUser({
      fullName: 'Client User Two',
      email: 'client-user-2@alfa.test',
    });
    const platformAdmin = await createDbUser({
      fullName: 'Platform Admin',
      platformRole: Role.PLATFORM_ADMIN,
    });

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
    await createDbMembership({
      userId: clientUser2.id,
      organizationId: clientA.id,
      role: Role.CLIENT_USER,
    });

    return {
      msp,
      clientA,
      clientB,
      mspAdmin,
      mspTech,
      clientAdmin,
      clientUser,
      clientUser2,
      platformAdmin,
    };
  }

  describe('Matriz de autorización y DELETE /api/tickets/:id', () => {
    it('PLATFORM_ADMIN recibe 403 en todos los endpoints de /api/tickets', async () => {
      const { msp, clientA, mspAdmin, platformAdmin } =
        await setupTenantFixture();
      const ticket = await createDbTicket({
        mspId: msp.id,
        organizationId: clientA.id,
        ticketNumber: 1,
        createdByUserId: mspAdmin.id,
      });

      const token = signAccessToken({ user: platformAdmin });

      await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: clientA.id,
          title: 'Ticket bloqueado',
          description: 'No debe permitirse',
          category: TicketCategory.OTHER,
        })
        .expect(403);

      await http()
        .get('/api/tickets')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);

      await http()
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(403);

      await http()
        .patch(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Nuevo' })
        .expect(403);

      await http()
        .delete(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(403);

      await http()
        .get(`/api/tickets/${ticket.id}/comments`)
        .set('Authorization', `Bearer ${token}`)
        .expect(403);

      await http()
        .post(`/api/tickets/${ticket.id}/comments`)
        .set('Authorization', `Bearer ${token}`)
        .send({ body: 'Comentario' })
        .expect(403);
    });

    it('DELETE /api/tickets/:id solo permite MSP_ADMIN (403 para MSP_TECHNICIAN, CLIENT_ADMIN y CLIENT_USER) e incluye tickets CLOSED', async () => {
      const { msp, clientA, mspAdmin, mspTech, clientAdmin, clientUser } =
        await setupTenantFixture();

      const ticket = await createDbTicket({
        mspId: msp.id,
        organizationId: clientA.id,
        ticketNumber: 1,
        createdByUserId: mspAdmin.id,
        requesterId: clientUser.id,
        status: TicketStatus.CLOSED,
        closedAt: new Date(),
      });

      const techToken = signAccessToken({
        user: mspTech,
        org: msp,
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
      const mspAdminToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      await http()
        .delete(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${techToken}`)
        .expect(403);

      await http()
        .delete(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${clientAdminToken}`)
        .expect(403);

      await http()
        .delete(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${clientUserToken}`)
        .expect(403);

      await http()
        .delete(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .expect(204);

      const deletedTicket = await dataSource.getRepository(Ticket).findOne({
        where: { id: ticket.id },
        withDeleted: true,
      });
      expect(deletedTicket?.deletedAt).not.toBeNull();
      expect(deletedTicket?.status).toBe(TicketStatus.CLOSED);

      await http()
        .get(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .expect(404);

      const deleteAudits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'ticket.deleted', entityId: ticket.id },
      });
      expect(deleteAudits).toHaveLength(1);
    });
  });

  describe('Numeración secuencial por MSP, contrato HTTP y listado determinístico', () => {
    it('asigna ticketNumber/code secuenciales independientes por MSP sin reutilizar tras DELETE y respeta TicketResponse sin mspId ni email', async () => {
      const { msp, clientA, clientB, mspAdmin, mspTech, clientUser } =
        await setupTenantFixture();

      const msp2 = await createDbOrganization({
        name: 'MSP Dos',
        slug: 'msp-dos',
        type: OrganizationType.MSP,
      });
      const clientMsp2 = await createDbOrganization({
        name: 'Cliente MSP Dos',
        slug: 'cliente-msp-dos',
        type: OrganizationType.CLIENT,
        mspId: msp2.id,
      });
      const msp2Admin = await createDbUser({
        fullName: 'MSP2 Admin',
        email: 'msp2-admin@other.test',
      });
      await createDbMembership({
        userId: msp2Admin.id,
        organizationId: msp2.id,
        role: Role.MSP_ADMIN,
      });

      const msp1Token = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });
      const msp2Token = signAccessToken({
        user: msp2Admin,
        org: msp2,
        role: Role.MSP_ADMIN,
      });

      const t1Res = await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${msp1Token}`)
        .send({
          organizationId: clientA.id,
          title: '  Sin acceso VPN  ',
          description: '  Error al conectar con certificado  ',
          priority: TicketPriority.HIGH,
          category: TicketCategory.NETWORK,
          requesterId: clientUser.id,
          assignedToId: mspTech.id,
        })
        .expect(201);

      const t1 = t1Res.body as TicketResponseDto & Record<string, unknown>;
      expect(t1.ticketNumber).toBe(1);
      expect(t1.code).toBe('TKT-0001');
      expect(t1.title).toBe('Sin acceso VPN');
      expect(t1.description).toBe('Error al conectar con certificado');
      expect(t1.status).toBe(TicketStatus.OPEN);
      expect(t1).not.toHaveProperty('mspId');
      expect(t1).not.toHaveProperty('deletedAt');
      expect(Object.keys(t1.createdBy).sort()).toEqual(['fullName', 'id']);
      expect(Object.keys(t1.requester!).sort()).toEqual(['fullName', 'id']);
      expect(Object.keys(t1.assignedTo!).sort()).toEqual(['fullName', 'id']);
      expect(t1.createdBy).not.toHaveProperty('email');
      expect(t1.requester).not.toHaveProperty('email');
      expect(t1.assignedTo).not.toHaveProperty('email');

      const t2Res = await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${msp1Token}`)
        .send({
          organizationId: clientB.id,
          title: 'Impresora offline',
          description: 'No responde en piso 3',
          category: TicketCategory.HARDWARE,
        })
        .expect(201);
      const t2 = t2Res.body as TicketResponseDto;
      expect(t2.ticketNumber).toBe(2);
      expect(t2.code).toBe('TKT-0002');
      expect(t2.requesterId).toBeNull();
      expect(t2.requester).toBeNull();

      // Eliminamos TKT-0002 y verificamos que el próximo en MSP 1 es TKT-0003
      await http()
        .delete(`/api/tickets/${t2.id}`)
        .set('Authorization', `Bearer ${msp1Token}`)
        .expect(204);

      const t3Res = await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${msp1Token}`)
        .send({
          organizationId: clientA.id,
          title: 'Cambio de contraseña',
          description: 'Bloqueo de cuenta',
          category: TicketCategory.ACCESS,
        })
        .expect(201);
      const t3 = t3Res.body as TicketResponseDto;
      expect(t3.ticketNumber).toBe(3);
      expect(t3.code).toBe('TKT-0003');

      // MSP 2 inicia su propia numeración en TKT-0001
      const msp2T1Res = await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${msp2Token}`)
        .send({
          organizationId: clientMsp2.id,
          title: 'Ticket de otra MSP',
          description: 'Secuencia independiente',
          category: TicketCategory.OTHER,
        })
        .expect(201);
      const msp2T1 = msp2T1Res.body as TicketResponseDto;
      expect(msp2T1.ticketNumber).toBe(1);
      expect(msp2T1.code).toBe('TKT-0001');
    });

    it('ordena GET /api/tickets por createdAt DESC, id DESC y aplica filtros, search escapado y exclusión mutua assignedToId/unassigned', async () => {
      const { msp, clientA, clientB, mspAdmin, mspTech, clientUser } =
        await setupTenantFixture();

      const sameTimestamp = new Date('2026-11-28T10:00:00.000Z');
      const newerTimestamp = new Date('2026-11-28T11:00:00.000Z');

      const repo = dataSource.getRepository(Ticket);
      const idLow = '00000000-0000-4000-8000-000000000001';
      const idHigh = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

      await repo.save(
        repo.create({
          id: idLow,
          mspId: msp.id,
          organizationId: clientA.id,
          ticketNumber: 1,
          code: 'TKT-0001',
          title: '100% uso de CPU_server',
          description: 'Alerta en nodo',
          status: TicketStatus.OPEN,
          priority: TicketPriority.HIGH,
          category: TicketCategory.HARDWARE,
          createdByUserId: mspAdmin.id,
          requesterId: clientUser.id,
          assignedToId: mspTech.id,
          createdAt: sameTimestamp,
        }),
      );

      await repo.save(
        repo.create({
          id: idHigh,
          mspId: msp.id,
          organizationId: clientB.id,
          ticketNumber: 2,
          code: 'TKT-0002',
          title: 'Mismo timestamp id mayor',
          description: 'Desempate por id DESC',
          status: TicketStatus.IN_PROGRESS,
          priority: TicketPriority.LOW,
          category: TicketCategory.SOFTWARE,
          createdByUserId: mspAdmin.id,
          assignedToId: null,
          createdAt: sameTimestamp,
        }),
      );

      await createDbTicket({
        mspId: msp.id,
        organizationId: clientA.id,
        ticketNumber: 3,
        title: 'Ticket más reciente',
        status: TicketStatus.OPEN,
        createdByUserId: mspAdmin.id,
        createdAt: newerTimestamp,
      });

      const mspToken = signAccessToken({
        user: mspTech,
        org: msp,
        role: Role.MSP_TECHNICIAN,
      });

      const listRes = await http()
        .get('/api/tickets')
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(200);

      const list = listRes.body as TicketListResponseDto;
      expect(list.meta.total).toBe(3);
      expect(list.items.map((item) => item.code)).toEqual([
        'TKT-0003',
        'TKT-0002',
        'TKT-0001',
      ]);

      // Filtro search escapando % y _
      const searchRes = await http()
        .get(`/api/tickets?search=${encodeURIComponent('100% uso de CPU_')}`)
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(200);
      expect((searchRes.body as TicketListResponseDto).items).toHaveLength(1);
      expect((searchRes.body as TicketListResponseDto).items[0]?.code).toBe(
        'TKT-0001',
      );

      // Filtro unassigned=true vs false
      const unassignedRes = await http()
        .get('/api/tickets?unassigned=true')
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(200);
      expect(
        (unassignedRes.body as TicketListResponseDto).items.map((i) => i.code),
      ).toEqual(['TKT-0003', 'TKT-0002']);

      // Combinación inválida assignedToId + unassigned -> 400
      await http()
        .get(`/api/tickets?assignedToId=${mspTech.id}&unassigned=true`)
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(400);

      // Booleano inválido en unassigned -> 400
      await http()
        .get('/api/tickets?unassigned=invalid')
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(400);
    });
  });

  describe('Reglas de requesterId, assignedToId, Asset y relaciones históricas', () => {
    it('valida requesterId y assignedToId por rol en POST, inmutabilidad en PATCH y rechazo de null en campos obligatorios', async () => {
      const {
        msp,
        clientA,
        clientB,
        mspAdmin,
        mspTech,
        clientAdmin,
        clientUser,
      } = await setupTenantFixture();

      const inactiveClientUser = await createDbUser({
        fullName: 'Inactive Client User',
        isActive: false,
      });
      await createDbMembership({
        userId: inactiveClientUser.id,
        organizationId: clientA.id,
        role: Role.CLIENT_USER,
      });

      const clientBUser = await createDbUser({ fullName: 'Client B User' });
      await createDbMembership({
        userId: clientBUser.id,
        organizationId: clientB.id,
        role: Role.CLIENT_USER,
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
      const mspAdminToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      // CLIENT_* enviando requesterId o assignedToId -> 403
      await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${clientUserToken}`)
        .send({
          title: 'Con requester explícito',
          description: 'Debe ser 403',
          category: TicketCategory.OTHER,
          requesterId: clientUser.id,
        })
        .expect(403);

      await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${clientAdminToken}`)
        .send({
          title: 'Con técnico explícito',
          description: 'Debe ser 403',
          category: TicketCategory.OTHER,
          assignedToId: null,
        })
        .expect(403);

      // CLIENT_ADMIN creando ticket fija requesterId = auth.userId y createdByUserId = auth.userId
      const clientCreatedRes = await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${clientAdminToken}`)
        .send({
          title: 'Creado por Client Admin',
          description: 'Solicitado por admin cliente',
          category: TicketCategory.SOFTWARE,
        })
        .expect(201);
      const clientCreated = clientCreatedRes.body as TicketResponseDto;
      expect(clientCreated.createdByUserId).toBe(clientAdmin.id);
      expect(clientCreated.requesterId).toBe(clientAdmin.id);

      // MSP creando ticket con requesterId inválido (MSP staff sin membership CLIENT, inactivo o de otra CLIENT) -> 400
      for (const invalidRequesterId of [
        mspTech.id,
        inactiveClientUser.id,
        clientBUser.id,
      ]) {
        await http()
          .post('/api/tickets')
          .set('Authorization', `Bearer ${mspAdminToken}`)
          .send({
            organizationId: clientA.id,
            title: 'Requester inválido',
            description: 'Debe responder 400',
            category: TicketCategory.ACCESS,
            requesterId: invalidRequesterId,
          })
          .expect(400);
      }

      // MSP creando ticket con assignedToId inválido (usuario CLIENT_USER) -> 400
      await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .send({
          organizationId: clientA.id,
          title: 'Técnico inválido',
          description: 'Debe responder 400',
          category: TicketCategory.ACCESS,
          assignedToId: clientUser.id,
        })
        .expect(400);

      // MSP puede fijar requesterId a CLIENT_ADMIN o CLIENT_USER de esa CLIENT
      const mspCreatedRes = await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .send({
          organizationId: clientA.id,
          title: 'Abierto por MSP para Client Admin',
          description: 'createdByUserId es MSP, requesterId es CLIENT_ADMIN',
          category: TicketCategory.NETWORK,
          requesterId: clientAdmin.id,
        })
        .expect(201);
      const mspCreated = mspCreatedRes.body as TicketResponseDto;
      expect(mspCreated.createdByUserId).toBe(mspAdmin.id);
      expect(mspCreated.requesterId).toBe(clientAdmin.id);

      // requesterId, organizationId, code, etc. son inmutables en PATCH -> 400
      for (const forbiddenBody of [
        { requesterId: clientUser.id },
        { organizationId: clientB.id },
        { code: 'TKT-9999' },
        { ticketNumber: 99 },
        { title: null },
        { status: null },
        {},
      ]) {
        await http()
          .patch(`/api/tickets/${mspCreated.id}`)
          .set('Authorization', `Bearer ${mspAdminToken}`)
          .send(forbiddenBody)
          .expect(400);
      }
    });

    it('vincula Asset válido de la misma CLIENT y conserva resúmenes históricos tras baja lógica de User y Asset', async () => {
      const { msp, clientA, clientB, mspAdmin, mspTech, clientUser } =
        await setupTenantFixture();

      const assetInClientA = await createDbAsset({
        organizationId: clientA.id,
        name: 'MacBook Pro 14',
        assetTag: 'MBP-01',
        category: AssetCategory.LAPTOP,
        status: AssetStatus.ACTIVE,
        assignedUserId: clientUser.id,
      });
      const assetInClientB = await createDbAsset({
        organizationId: clientB.id,
        name: 'Switch B',
        category: AssetCategory.NETWORK,
      });
      const deletedAsset = await createDbAsset({
        organizationId: clientA.id,
        name: 'Impresora Eliminada',
        deletedAt: new Date(),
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

      // Asset de otra CLIENT o eliminado -> 400
      await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .send({
          organizationId: clientA.id,
          title: 'Asset ajeno',
          description: 'Debe fallar',
          category: TicketCategory.HARDWARE,
          assetId: assetInClientB.id,
        })
        .expect(400);

      await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .send({
          organizationId: clientA.id,
          title: 'Asset eliminado',
          description: 'Debe fallar',
          category: TicketCategory.HARDWARE,
          assetId: deletedAsset.id,
        })
        .expect(400);

      // Crear ticket con asset válido
      const createdRes = await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${mspTechToken}`)
        .send({
          organizationId: clientA.id,
          title: 'Pantalla parpadea',
          description: 'Equipo vinculado al ticket',
          category: TicketCategory.HARDWARE,
          requesterId: clientUser.id,
          assignedToId: mspTech.id,
          assetId: assetInClientA.id,
        })
        .expect(201);
      const created = createdRes.body as TicketResponseDto;
      expect(created.assetId).toBe(assetInClientA.id);
      expect(created.asset?.name).toBe('MacBook Pro 14');

      // Agregar comentario del cliente antes de darlo de baja
      const clientUserToken = signAccessToken({
        user: clientUser,
        org: clientA,
        role: Role.CLIENT_USER,
      });
      await http()
        .post(`/api/tickets/${created.id}/comments`)
        .set('Authorization', `Bearer ${clientUserToken}`)
        .send({ body: 'Adjunto detalles del parpadeo' })
        .expect(201);

      // Baja lógica del Asset vía API sigue permitida aunque esté referenciado en Ticket
      await http()
        .delete(`/api/assets/${assetInClientA.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .expect(204);

      // Baja lógica del User solicitante y del técnico creador
      await http()
        .delete(`/api/users/${clientUser.id}?organizationId=${clientA.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .expect(204);

      await dataSource.getRepository(User).softDelete(mspTech.id);

      // Consultar ticket y comentarios conserva todos los resúmenes históricos (withDeleted: true)
      const detailRes = await http()
        .get(`/api/tickets/${created.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .expect(200);
      const detail = detailRes.body as TicketResponseDto;
      expect(detail.createdBy).toEqual({
        id: mspTech.id,
        fullName: 'MSP Tech',
      });
      expect(detail.requester).toEqual({
        id: clientUser.id,
        fullName: 'Client User',
      });
      expect(detail.asset).toEqual({
        id: assetInClientA.id,
        name: 'MacBook Pro 14',
        assetTag: 'MBP-01',
        category: AssetCategory.LAPTOP,
        status: AssetStatus.ACTIVE,
      });

      const commentsRes = await http()
        .get(`/api/tickets/${created.id}/comments`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .expect(200);
      const comments = commentsRes.body as TicketCommentListResponseDto;
      expect(comments.items).toHaveLength(1);
      expect(comments.items[0]?.author).toEqual({
        id: clientUser.id,
        fullName: 'Client User',
      });
      expect(comments.items[0]?.author).not.toHaveProperty('email');
    });
  });

  describe('Ciclo de vida de 5 estados, no-op, comentarios y notas internas', () => {
    it('ejecuta transiciones MSP y CLIENT (RESOLVED -> OPEN | CLOSED), bloqueo terminal en CLOSED y no-op sin auditoría', async () => {
      const { msp, clientA, mspAdmin, mspTech, clientAdmin, clientUser } =
        await setupTenantFixture();

      const mspTechToken = signAccessToken({
        user: mspTech,
        org: msp,
        role: Role.MSP_TECHNICIAN,
      });
      const mspAdminToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });
      const clientUserToken = signAccessToken({
        user: clientUser,
        org: clientA,
        role: Role.CLIENT_USER,
      });
      const clientAdminToken = signAccessToken({
        user: clientAdmin,
        org: clientA,
        role: Role.CLIENT_ADMIN,
      });

      const createdRes = await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${clientUserToken}`)
        .send({
          title: 'Falla de red',
          description: 'Sin internet',
          category: TicketCategory.NETWORK,
        })
        .expect(201);
      const ticket = createdRes.body as TicketResponseDto;

      // CLIENT_* no puede transicionar desde OPEN -> 409; ni enviar campos distintos de status -> 403; ni estados intermedios -> 403
      await http()
        .patch(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${clientUserToken}`)
        .send({ status: TicketStatus.CLOSED })
        .expect(409);

      await http()
        .patch(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${clientAdminToken}`)
        .send({ title: 'Editado por cliente' })
        .expect(403);

      await http()
        .patch(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${clientAdminToken}`)
        .send({ status: TicketStatus.IN_PROGRESS })
        .expect(403);

      // MSP: OPEN -> IN_PROGRESS -> WAITING_CLIENT -> RESOLVED
      await http()
        .patch(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${mspTechToken}`)
        .send({ status: TicketStatus.IN_PROGRESS, assignedToId: mspTech.id })
        .expect(200);

      await http()
        .patch(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${mspTechToken}`)
        .send({ status: TicketStatus.WAITING_CLIENT })
        .expect(200);

      const resolvedRes = await http()
        .patch(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${mspTechToken}`)
        .send({ status: TicketStatus.RESOLVED })
        .expect(200);
      const resolved = resolvedRes.body as TicketResponseDto;
      expect(resolved.status).toBe(TicketStatus.RESOLVED);
      expect(resolved.resolvedAt).not.toBeNull();
      expect(resolved.closedAt).toBeNull();

      // no-op: no registra eventos adicionales en AuditLog
      const auditCountBeforeNoOp = await dataSource
        .getRepository(AuditLog)
        .count({ where: { entityId: ticket.id } });

      await http()
        .patch(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${mspTechToken}`)
        .send({ status: TicketStatus.RESOLVED, title: 'Falla de red' })
        .expect(200);

      const auditCountAfterNoOp = await dataSource
        .getRepository(AuditLog)
        .count({ where: { entityId: ticket.id } });
      expect(auditCountAfterNoOp).toBe(auditCountBeforeNoOp);

      // CLIENT_USER reabre RESOLVED -> OPEN (limpia resolvedAt)
      const reopenedRes = await http()
        .patch(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${clientUserToken}`)
        .send({ status: TicketStatus.OPEN })
        .expect(200);
      const reopened = reopenedRes.body as TicketResponseDto;
      expect(reopened.status).toBe(TicketStatus.OPEN);
      expect(reopened.resolvedAt).toBeNull();
      expect(reopened.closedAt).toBeNull();

      // MSP vuelve a resolver y CLIENT_ADMIN confirma cierre RESOLVED -> CLOSED
      await http()
        .patch(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${mspTechToken}`)
        .send({ status: TicketStatus.RESOLVED })
        .expect(200);

      const closedRes = await http()
        .patch(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${clientAdminToken}`)
        .send({ status: TicketStatus.CLOSED })
        .expect(200);
      const closed = closedRes.body as TicketResponseDto;
      expect(closed.status).toBe(TicketStatus.CLOSED);
      expect(closed.resolvedAt).not.toBeNull();
      expect(closed.closedAt).not.toBeNull();

      // En CLOSED, cualquier PATCH y cualquier POST /comments responden 409 incluso para MSP_ADMIN
      await http()
        .patch(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .send({ status: TicketStatus.OPEN })
        .expect(409);

      await http()
        .patch(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .send({ title: 'Nuevo título' })
        .expect(409);

      await http()
        .post(`/api/tickets/${ticket.id}/comments`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .send({ body: 'Comentario tardío' })
        .expect(409);
    });

    it('gestiona comentarios públicos e internos (isInternal) respetando orden cronológico y exclusión para CLIENT_*', async () => {
      const { msp, clientA, mspTech, clientAdmin, clientUser } =
        await setupTenantFixture();

      const ticket = await createDbTicket({
        mspId: msp.id,
        organizationId: clientA.id,
        ticketNumber: 1,
        createdByUserId: clientUser.id,
        requesterId: clientUser.id,
        status: TicketStatus.OPEN,
      });

      const mspTechToken = signAccessToken({
        user: mspTech,
        org: msp,
        role: Role.MSP_TECHNICIAN,
      });
      const clientUserToken = signAccessToken({
        user: clientUser,
        org: clientA,
        role: Role.CLIENT_USER,
      });
      const clientAdminToken = signAccessToken({
        user: clientAdmin,
        org: clientA,
        role: Role.CLIENT_ADMIN,
      });

      // CLIENT_* enviando isInternal=true -> 403
      await http()
        .post(`/api/tickets/${ticket.id}/comments`)
        .set('Authorization', `Bearer ${clientUserToken}`)
        .send({ body: 'Intento nota interna', isInternal: true })
        .expect(403);

      await http()
        .post(`/api/tickets/${ticket.id}/comments`)
        .set('Authorization', `Bearer ${clientAdminToken}`)
        .send({ body: 'Intento nota interna admin', isInternal: true })
        .expect(403);

      // Público por cliente
      const c1Res = await http()
        .post(`/api/tickets/${ticket.id}/comments`)
        .set('Authorization', `Bearer ${clientUserToken}`)
        .send({ body: 'Primer comentario público' })
        .expect(201);
      const c1 = c1Res.body as TicketCommentResponseDto;
      expect(c1.isInternal).toBe(false);

      // Nota interna por MSP
      const c2Res = await http()
        .post(`/api/tickets/${ticket.id}/comments`)
        .set('Authorization', `Bearer ${mspTechToken}`)
        .send({ body: 'Nota interna del técnico', isInternal: true })
        .expect(201);
      const c2 = c2Res.body as TicketCommentResponseDto;
      expect(c2.isInternal).toBe(true);

      // Público por MSP
      const c3Res = await http()
        .post(`/api/tickets/${ticket.id}/comments`)
        .set('Authorization', `Bearer ${mspTechToken}`)
        .send({ body: 'Respuesta pública del técnico', isInternal: false })
        .expect(201);
      const c3 = c3Res.body as TicketCommentResponseDto;

      // Comentar nunca altera el estado del ticket
      const reloaded = await dataSource.getRepository(Ticket).findOne({
        where: { id: ticket.id },
      });
      expect(reloaded?.status).toBe(TicketStatus.OPEN);

      // MSP ve los 3 comentarios en orden cronológico ASC
      const mspListRes = await http()
        .get(`/api/tickets/${ticket.id}/comments`)
        .set('Authorization', `Bearer ${mspTechToken}`)
        .expect(200);
      const mspList = mspListRes.body as TicketCommentListResponseDto;
      expect(mspList.items.map((item) => item.id)).toEqual([
        c1.id,
        c2.id,
        c3.id,
      ]);

      // CLIENT_USER y CLIENT_ADMIN ven solo los 2 públicos
      for (const token of [clientUserToken, clientAdminToken]) {
        const clientListRes = await http()
          .get(`/api/tickets/${ticket.id}/comments`)
          .set('Authorization', `Bearer ${token}`)
          .expect(200);
        const clientList = clientListRes.body as TicketCommentListResponseDto;
        expect(clientList.items.map((item) => item.id)).toEqual([c1.id, c3.id]);
        expect(clientList.items.every((item) => !item.isInternal)).toBe(true);
      }
    });
  });

  describe('Visibilidad CLIENT_USER, CLIENT SUSPENDED y aislamiento multi-tenant', () => {
    it('CLIENT_USER solo accede a sus propios tickets (403 en ajenos/sin requester) y MSP lee CLIENT SUSPENDED pero mutaciones responden 409', async () => {
      const {
        msp,
        clientA,
        clientB,
        mspAdmin,
        mspTech,
        clientAdmin,
        clientUser,
        clientUser2,
      } = await setupTenantFixture();

      const suspendedClient = await createDbOrganization({
        name: 'Cliente Suspendida',
        slug: 'cliente-suspendida',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });

      const ownTicket = await createDbTicket({
        mspId: msp.id,
        organizationId: clientA.id,
        ticketNumber: 1,
        createdByUserId: clientUser.id,
        requesterId: clientUser.id,
      });
      const otherUserTicket = await createDbTicket({
        mspId: msp.id,
        organizationId: clientA.id,
        ticketNumber: 2,
        createdByUserId: clientUser2.id,
        requesterId: clientUser2.id,
      });
      const nullRequesterTicket = await createDbTicket({
        mspId: msp.id,
        organizationId: clientA.id,
        ticketNumber: 3,
        createdByUserId: mspAdmin.id,
        requesterId: null,
      });
      const suspendedTicket = await createDbTicket({
        mspId: msp.id,
        organizationId: suspendedClient.id,
        ticketNumber: 4,
        createdByUserId: mspAdmin.id,
      });
      const foreignClientTicket = await createDbTicket({
        mspId: msp.id,
        organizationId: clientB.id,
        ticketNumber: 5,
        createdByUserId: mspAdmin.id,
      });

      const clientUserToken = signAccessToken({
        user: clientUser,
        org: clientA,
        role: Role.CLIENT_USER,
      });
      const clientAdminToken = signAccessToken({
        user: clientAdmin,
        org: clientA,
        role: Role.CLIENT_ADMIN,
      });
      const mspTechToken = signAccessToken({
        user: mspTech,
        org: msp,
        role: Role.MSP_TECHNICIAN,
      });
      const mspAdminToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      // CLIENT_USER solo lista ownTicket
      const userListRes = await http()
        .get('/api/tickets')
        .set('Authorization', `Bearer ${clientUserToken}`)
        .expect(200);
      expect(
        (userListRes.body as TicketListResponseDto).items.map((t) => t.id),
      ).toEqual([ownTicket.id]);

      // CLIENT_USER filtrando por requesterId ajeno -> 403
      await http()
        .get(`/api/tickets?requesterId=${clientUser2.id}`)
        .set('Authorization', `Bearer ${clientUserToken}`)
        .expect(403);

      // CLIENT_USER accediendo a ticket de otro usuario o con requesterId=null -> 403 sin auditoría cross-tenant
      for (const forbiddenId of [otherUserTicket.id, nullRequesterTicket.id]) {
        await http()
          .get(`/api/tickets/${forbiddenId}`)
          .set('Authorization', `Bearer ${clientUserToken}`)
          .expect(403);
        await http()
          .patch(`/api/tickets/${forbiddenId}`)
          .set('Authorization', `Bearer ${clientUserToken}`)
          .send({ status: TicketStatus.CLOSED })
          .expect(403);
        await http()
          .get(`/api/tickets/${forbiddenId}/comments`)
          .set('Authorization', `Bearer ${clientUserToken}`)
          .expect(403);
        await http()
          .post(`/api/tickets/${forbiddenId}/comments`)
          .set('Authorization', `Bearer ${clientUserToken}`)
          .send({ body: 'No permitido' })
          .expect(403);
      }

      // CLIENT_ADMIN ve los 3 tickets de clientA
      const adminListRes = await http()
        .get('/api/tickets')
        .set('Authorization', `Bearer ${clientAdminToken}`)
        .expect(200);
      expect((adminListRes.body as TicketListResponseDto).meta.total).toBe(3);

      // MSP lee CLIENT SUSPENDED -> 200, muta -> 409
      await http()
        .get(`/api/tickets?organizationId=${suspendedClient.id}`)
        .set('Authorization', `Bearer ${mspTechToken}`)
        .expect(200);
      await http()
        .get(`/api/tickets/${suspendedTicket.id}`)
        .set('Authorization', `Bearer ${mspTechToken}`)
        .expect(200);
      await http()
        .get(`/api/tickets/${suspendedTicket.id}/comments`)
        .set('Authorization', `Bearer ${mspTechToken}`)
        .expect(200);

      await http()
        .post('/api/tickets')
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .send({
          organizationId: suspendedClient.id,
          title: 'En suspendida',
          description: 'Debe ser 409',
          category: TicketCategory.OTHER,
        })
        .expect(409);

      await http()
        .patch(`/api/tickets/${suspendedTicket.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .send({ title: 'Edit en suspendida' })
        .expect(409);

      await http()
        .post(`/api/tickets/${suspendedTicket.id}/comments`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .send({ body: 'Comentario en suspendida' })
        .expect(409);

      await http()
        .delete(`/api/tickets/${suspendedTicket.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .expect(409);

      // Cross-tenant: clientA accediendo a ticket/org de clientB -> 404 + auth.cross_tenant_denied
      await http()
        .get(`/api/tickets?organizationId=${clientB.id}`)
        .set('Authorization', `Bearer ${clientAdminToken}`)
        .expect(404);

      await http()
        .get(`/api/tickets/${foreignClientTicket.id}`)
        .set('Authorization', `Bearer ${clientUserToken}`)
        .expect(404);

      await http()
        .patch(`/api/tickets/${foreignClientTicket.id}`)
        .set('Authorization', `Bearer ${clientAdminToken}`)
        .send({ status: TicketStatus.CLOSED })
        .expect(404);

      const crossTenantLogs = await dataSource.getRepository(AuditLog).find({
        where: { action: 'auth.cross_tenant_denied' },
      });
      expect(crossTenantLogs).toHaveLength(3);
    });
  });

  describe('Integración transaccional con UsersService y OrganizationsService', () => {
    it('desactivar membership en MSP desasigna tickets no cerrados sin cambiar status y conserva CLOSED, requesterId, createdByUserId y comentarios', async () => {
      const { msp, clientA, mspAdmin, mspTech, clientUser } =
        await setupTenantFixture();

      const openTicket = await createDbTicket({
        mspId: msp.id,
        organizationId: clientA.id,
        ticketNumber: 1,
        status: TicketStatus.IN_PROGRESS,
        createdByUserId: mspTech.id,
        requesterId: clientUser.id,
        assignedToId: mspTech.id,
      });

      const closedTicket = await createDbTicket({
        mspId: msp.id,
        organizationId: clientA.id,
        ticketNumber: 2,
        status: TicketStatus.CLOSED,
        closedAt: new Date(),
        createdByUserId: mspTech.id,
        requesterId: clientUser.id,
        assignedToId: mspTech.id,
      });

      const commentRepo = dataSource.getRepository(TicketComment);
      const comment = await commentRepo.save(
        commentRepo.create({
          id: randomUUID(),
          ticketId: openTicket.id,
          organizationId: clientA.id,
          authorUserId: mspTech.id,
          body: 'Comentario histórico del técnico',
          isInternal: false,
        }),
      );

      const mspAdminToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      await http()
        .patch(`/api/users/${mspTech.id}/membership`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .send({ isActive: false })
        .expect(200);

      const reloadedOpen = await dataSource.getRepository(Ticket).findOne({
        where: { id: openTicket.id },
      });
      expect(reloadedOpen?.assignedToId).toBeNull();
      expect(reloadedOpen?.status).toBe(TicketStatus.IN_PROGRESS);
      expect(reloadedOpen?.createdByUserId).toBe(mspTech.id);
      expect(reloadedOpen?.requesterId).toBe(clientUser.id);

      const reloadedClosed = await dataSource.getRepository(Ticket).findOne({
        where: { id: closedTicket.id },
      });
      expect(reloadedClosed?.assignedToId).toBe(mspTech.id);

      const reloadedComment = await commentRepo.findOne({
        where: { id: comment.id },
      });
      expect(reloadedComment?.authorUserId).toBe(mspTech.id);

      const unassignAudits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'ticket.unassigned' },
      });
      expect(unassignAudits).toHaveLength(1);
      expect(unassignAudits[0]?.entityId).toBe(openTicket.id);
      expect(unassignAudits[0]?.organizationId).toBe(clientA.id);
      expect(unassignAudits[0]?.metadata).toEqual({
        code: 'TKT-0001',
        previousAssignedToId: mspTech.id,
        reason: 'membership_deactivated',
      });
    });

    it('eliminar técnico MSP (DELETE /api/users/:id) desasigna tickets no cerrados y audita ticket.unassigned con reason user_deleted', async () => {
      const { msp, clientA, mspAdmin, mspTech, clientUser } =
        await setupTenantFixture();

      const openTicket = await createDbTicket({
        mspId: msp.id,
        organizationId: clientA.id,
        ticketNumber: 1,
        status: TicketStatus.WAITING_CLIENT,
        createdByUserId: clientUser.id,
        requesterId: clientUser.id,
        assignedToId: mspTech.id,
      });

      const closedTicket = await createDbTicket({
        mspId: msp.id,
        organizationId: clientA.id,
        ticketNumber: 2,
        status: TicketStatus.CLOSED,
        closedAt: new Date(),
        createdByUserId: mspTech.id,
        assignedToId: mspTech.id,
      });

      const mspAdminToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      await http()
        .delete(`/api/users/${mspTech.id}?organizationId=${msp.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .expect(204);

      const reloadedOpen = await dataSource.getRepository(Ticket).findOne({
        where: { id: openTicket.id },
      });
      expect(reloadedOpen?.assignedToId).toBeNull();
      expect(reloadedOpen?.status).toBe(TicketStatus.WAITING_CLIENT);

      const reloadedClosed = await dataSource.getRepository(Ticket).findOne({
        where: { id: closedTicket.id },
      });
      expect(reloadedClosed?.assignedToId).toBe(mspTech.id);

      const unassignAudits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'ticket.unassigned' },
      });
      expect(unassignAudits).toHaveLength(1);
      expect(unassignAudits[0]?.metadata).toEqual({
        code: 'TKT-0001',
        previousAssignedToId: mspTech.id,
        reason: 'user_deleted',
      });
    });

    it('DELETE /api/organizations/:id rechaza con 409 si la CLIENT o MSP conserva tickets no eliminados y permite baja tras eliminarlos', async () => {
      const { msp, mspAdmin, platformAdmin } = await setupTenantFixture();

      const clientWithTicket = await createDbOrganization({
        name: 'Cliente Con Ticket',
        slug: 'cliente-con-ticket',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });
      const ticket = await createDbTicket({
        mspId: msp.id,
        organizationId: clientWithTicket.id,
        ticketNumber: 1,
        status: TicketStatus.CLOSED,
        closedAt: new Date(),
        createdByUserId: mspAdmin.id,
      });

      const mspAdminToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      const conflictClientRes = await http()
        .delete(`/api/organizations/${clientWithTicket.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .expect(409);
      expect((conflictClientRes.body as { message: string }).message).toBe(
        'No se puede eliminar la organización porque tiene tickets asociados no eliminados',
      );

      // Baja lógica del ticket permite eliminar la CLIENT
      await http()
        .delete(`/api/tickets/${ticket.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .expect(204);

      await http()
        .delete(`/api/organizations/${clientWithTicket.id}`)
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .expect(204);

      // Modo PLATFORM sobre MSP con hija eliminada que aún conserva ticket no eliminado -> 409
      const emptyMsp = await createDbOrganization({
        name: 'MSP Con Ticket Residual',
        slug: 'msp-ticket-residual',
        type: OrganizationType.MSP,
      });
      const deletedChild = await createDbOrganization({
        name: 'Hija Eliminada',
        slug: 'hija-eliminada-tkt',
        type: OrganizationType.CLIENT,
        mspId: emptyMsp.id,
        deletedAt: new Date(),
      });
      await createDbTicket({
        mspId: emptyMsp.id,
        organizationId: deletedChild.id,
        ticketNumber: 1,
        createdByUserId: mspAdmin.id,
      });

      const platformToken = signAccessToken({ user: platformAdmin });
      const conflictMspRes = await http()
        .delete(`/api/organizations/${emptyMsp.id}`)
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(409);
      expect((conflictMspRes.body as { message: string }).message).toBe(
        'No se puede eliminar la organización porque tiene tickets asociados no eliminados',
      );
    });
  });
});
