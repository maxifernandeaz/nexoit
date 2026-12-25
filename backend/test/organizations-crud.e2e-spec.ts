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
} from '../src/database/entities/enums.js';
import { Membership } from '../src/database/entities/membership.entity.js';
import { Organization } from '../src/database/entities/organization.entity.js';
import { RefreshToken } from '../src/database/entities/refresh-token.entity.js';
import { User } from '../src/database/entities/user.entity.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import { AuditLog } from '../src/database/entities/audit-log.entity.js';
import { truncateAll } from './helpers/test-db.js';

describe('Organizations Endpoints (e2e) - GET /api/organizations & GET /api/organizations/:id', () => {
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
    return await repo.save(
      repo.create({
        id: randomUUID(),
        email: params.email ?? `user-${randomUUID()}@example.com`,
        fullName: params.fullName ?? 'Test User',
        passwordHash: 'dummy-hash',
        platformRole: params.platformRole ?? null,
        isActive: params.isActive ?? true,
        deletedAt: params.deletedAt ?? null,
        sessionVersion: params.sessionVersion ?? 1,
      }),
    );
  }

  async function createDbOrganization(params: {
    name: string;
    slug: string;
    type: OrganizationType;
    status?: OrganizationStatus;
    mspId?: string | null;
    deletedAt?: Date | null;
  }): Promise<Organization> {
    const repo = dataSource.getRepository(Organization);
    return await repo.save(
      repo.create({
        id: randomUUID(),
        name: params.name,
        slug: params.slug,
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
    return await repo.save(
      repo.create({
        id: randomUUID(),
        userId: params.userId,
        organizationId: params.organizationId,
        role: params.role,
        isActive: params.isActive ?? true,
      }),
    );
  }

  function generateBearerToken(params: {
    userId: string;
    orgId: string | null;
    mspId: string | null;
    role: Role | null;
    platformRole: Role | null;
    sessionVersion?: number;
  }): string {
    return tokenService.generateAccessToken({
      userId: params.userId,
      orgId: params.orgId,
      mspId: params.mspId,
      role: params.role,
      platformRole: params.platformRole,
      sessionVersion: params.sessionVersion ?? 1,
    });
  }

  describe('Autorización y RolesGuard / OrganizationAccessGuard', () => {
    it('debe responder 401 si no se envía Authorization Bearer', async () => {
      const res = await request(app.getHttpServer()).get('/api/organizations');

      expect(res.status).toBe(401);
      expect(res.body.statusCode).toBe(401);
    });

    it('debe responder 403 si MSP_ADMIN intenta acceder con contexto CLIENT activo', async () => {
      const user = await createDbUser();
      const msp = await createDbOrganization({
        name: 'MSP Alfa',
        slug: 'msp-alfa',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client Beta',
        slug: 'client-beta',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });

      // La membresía MSP en la MSP propietaria confiere rol efectivo MSP_ADMIN sobre la CLIENT
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const token = generateBearerToken({
        userId: user.id,
        orgId: client.id,
        mspId: msp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      const res = await request(app.getHttpServer())
        .get('/api/organizations')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        statusCode: 403,
        message: 'Acceso denegado',
      });
    });

    it('debe responder 403 si un usuario tiene roles no autorizados (MSP_TECHNICIAN, CLIENT_ADMIN, CLIENT_USER)', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Central',
        slug: 'msp-central',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client Central',
        slug: 'client-central',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });

      // 1. MSP_TECHNICIAN en su MSP
      const techUser = await createDbUser();
      await createDbMembership({
        userId: techUser.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
      });
      const techToken = generateBearerToken({
        userId: techUser.id,
        orgId: msp.id,
        mspId: msp.id,
        role: Role.MSP_TECHNICIAN,
        platformRole: null,
      });

      const resTech = await request(app.getHttpServer())
        .get('/api/organizations')
        .set('Authorization', `Bearer ${techToken}`);

      expect(resTech.status).toBe(403);
      expect(resTech.body).toEqual({
        statusCode: 403,
        message: 'Acceso denegado',
      });

      // 2. CLIENT_ADMIN en su CLIENT
      const clientAdminUser = await createDbUser();
      await createDbMembership({
        userId: clientAdminUser.id,
        organizationId: client.id,
        role: Role.CLIENT_ADMIN,
      });
      const clientAdminToken = generateBearerToken({
        userId: clientAdminUser.id,
        orgId: client.id,
        mspId: msp.id,
        role: Role.CLIENT_ADMIN,
        platformRole: null,
      });

      const resClientAdmin = await request(app.getHttpServer())
        .get('/api/organizations')
        .set('Authorization', `Bearer ${clientAdminToken}`);

      expect(resClientAdmin.status).toBe(403);
      expect(resClientAdmin.body).toEqual({
        statusCode: 403,
        message: 'Acceso denegado',
      });

      // 3. CLIENT_USER en su CLIENT
      const clientUser = await createDbUser();
      await createDbMembership({
        userId: clientUser.id,
        organizationId: client.id,
        role: Role.CLIENT_USER,
      });
      const clientUserToken = generateBearerToken({
        userId: clientUser.id,
        orgId: client.id,
        mspId: msp.id,
        role: Role.CLIENT_USER,
        platformRole: null,
      });

      const resClientUser = await request(app.getHttpServer())
        .get('/api/organizations')
        .set('Authorization', `Bearer ${clientUserToken}`);

      expect(resClientUser.status).toBe(403);
      expect(resClientUser.body).toEqual({
        statusCode: 403,
        message: 'Acceso denegado',
      });
    });
  });

  describe('GET /api/organizations - Aislamiento por ámbito', () => {
    it('PLATFORM_ADMIN: lista solo organizaciones MSP no eliminadas, excluyendo CLIENTs y soft-deleted', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      // Crear MSPs (activas y suspendidas)
      const msp1 = await createDbOrganization({
        name: 'MSP Uno',
        slug: 'msp-uno',
        type: OrganizationType.MSP,
        status: OrganizationStatus.ACTIVE,
      });
      const msp2 = await createDbOrganization({
        name: 'MSP Dos (Suspendida)',
        slug: 'msp-dos',
        type: OrganizationType.MSP,
        status: OrganizationStatus.SUSPENDED,
      });

      // Crear MSP eliminada (no debe aparecer)
      await createDbOrganization({
        name: 'MSP Eliminada',
        slug: 'msp-eliminada',
        type: OrganizationType.MSP,
        deletedAt: new Date(),
      });

      // Crear CLIENTs (no deben aparecer en listado de plataforma)
      await createDbOrganization({
        name: 'Cliente de MSP Uno',
        slug: 'cliente-msp-uno',
        type: OrganizationType.CLIENT,
        mspId: msp1.id,
      });

      const res = await request(app.getHttpServer())
        .get('/api/organizations')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.meta).toEqual({
        page: 1,
        limit: 20,
        total: 2,
        totalPages: 1,
      });

      const items = res.body.items as Array<Record<string, unknown>>;
      expect(items).toHaveLength(2);
      expect(items.map((i) => i.id)).toEqual([msp2.id, msp1.id]); // orden name ASC: 'MSP Dos (Suspendida)' < 'MSP Uno'
      for (const item of items) {
        expect(item.type).toBe(OrganizationType.MSP);
        expect(item).not.toHaveProperty('deletedAt');
      }
    });

    it('MSP_ADMIN: lista su propia MSP activa y sus CLIENTs (activas y suspendidas), excluyendo ajenas y soft-deleted', async () => {
      // MSP propia
      const myMsp = await createDbOrganization({
        name: 'Mi MSP Principal',
        slug: 'mi-msp-principal',
        type: OrganizationType.MSP,
      });

      const user = await createDbUser();
      await createDbMembership({
        userId: user.id,
        organizationId: myMsp.id,
        role: Role.MSP_ADMIN,
      });

      const token = generateBearerToken({
        userId: user.id,
        orgId: myMsp.id,
        mspId: myMsp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      // Mis CLIENTs
      const myClientActive = await createDbOrganization({
        name: 'Cliente Propio A',
        slug: 'cliente-propio-a',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId: myMsp.id,
      });
      const myClientSuspended = await createDbOrganization({
        name: 'Cliente Propio B (Suspendido)',
        slug: 'cliente-propio-b',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: myMsp.id,
      });
      // Mi CLIENT eliminada
      await createDbOrganization({
        name: 'Cliente Propio Eliminado',
        slug: 'cliente-propio-del',
        type: OrganizationType.CLIENT,
        mspId: myMsp.id,
        deletedAt: new Date(),
      });

      // Otra MSP ajena y su CLIENT ajena
      const otherMsp = await createDbOrganization({
        name: 'Otra MSP Ajena',
        slug: 'otra-msp-ajena',
        type: OrganizationType.MSP,
      });
      await createDbOrganization({
        name: 'Cliente de Otra MSP',
        slug: 'cliente-otra-msp',
        type: OrganizationType.CLIENT,
        mspId: otherMsp.id,
      });

      const res = await request(app.getHttpServer())
        .get('/api/organizations')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(3); // myMsp, myClientActive, myClientSuspended

      const itemSlugs = (res.body.items as Array<{ slug: string }>).map(
        (i) => i.slug,
      );
      expect(itemSlugs).toContain(myMsp.slug);
      expect(itemSlugs).toContain(myClientActive.slug);
      expect(itemSlugs).toContain(myClientSuspended.slug);

      expect(itemSlugs).not.toContain('otra-msp-ajena');
      expect(itemSlugs).not.toContain('cliente-otra-msp');
      expect(itemSlugs).not.toContain('cliente-propio-del');
    });
  });

  describe('GET /api/organizations - Paginación, orden y filtros', () => {
    it('paginación: respeta page, limit y calcula meta correctamente (incluyendo total = 0)', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      // Total = 0 cuando no hay organizaciones
      const emptyRes = await request(app.getHttpServer())
        .get('/api/organizations')
        .set('Authorization', `Bearer ${token}`);

      expect(emptyRes.status).toBe(200);
      expect(emptyRes.body).toEqual({
        items: [],
        meta: {
          page: 1,
          limit: 20,
          total: 0,
          totalPages: 0,
        },
      });

      // Crear 5 MSPs
      for (let i = 1; i <= 5; i++) {
        await createDbOrganization({
          name: `Org ${i}`,
          slug: `org-${i}`,
          type: OrganizationType.MSP,
        });
      }

      // Página 1 limit 2
      const resPage1 = await request(app.getHttpServer())
        .get('/api/organizations?page=1&limit=2')
        .set('Authorization', `Bearer ${token}`);

      expect(resPage1.status).toBe(200);
      expect(resPage1.body.meta).toEqual({
        page: 1,
        limit: 2,
        total: 5,
        totalPages: 3,
      });
      expect(resPage1.body.items).toHaveLength(2);

      // Página 3 limit 2 (debe tener 1 elemento)
      const resPage3 = await request(app.getHttpServer())
        .get('/api/organizations?page=3&limit=2')
        .set('Authorization', `Bearer ${token}`);

      expect(resPage3.status).toBe(200);
      expect(resPage3.body.meta).toEqual({
        page: 3,
        limit: 2,
        total: 5,
        totalPages: 3,
      });
      expect(resPage3.body.items).toHaveLength(1);
    });

    it('orden: ordena de manera determinista por name ASC, id ASC', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      await createDbOrganization({
        name: 'Zeta MSP',
        slug: 'zeta-msp',
        type: OrganizationType.MSP,
      });
      await createDbOrganization({
        name: 'Alfa MSP',
        slug: 'alfa-msp',
        type: OrganizationType.MSP,
      });
      await createDbOrganization({
        name: 'Beta MSP',
        slug: 'beta-msp',
        type: OrganizationType.MSP,
      });

      const res = await request(app.getHttpServer())
        .get('/api/organizations')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      const names = (res.body.items as Array<{ name: string }>).map(
        (i) => i.name,
      );
      expect(names).toEqual(['Alfa MSP', 'Beta MSP', 'Zeta MSP']);
    });

    it('filtro status: filtra por ACTIVE o SUSPENDED, o responde 400 si es inválido', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      await createDbOrganization({
        name: 'MSP Activa',
        slug: 'msp-activa',
        type: OrganizationType.MSP,
        status: OrganizationStatus.ACTIVE,
      });
      await createDbOrganization({
        name: 'MSP Suspendida',
        slug: 'msp-susp',
        type: OrganizationType.MSP,
        status: OrganizationStatus.SUSPENDED,
      });

      // Solo activas
      const resActive = await request(app.getHttpServer())
        .get('/api/organizations?status=ACTIVE')
        .set('Authorization', `Bearer ${token}`);

      expect(resActive.status).toBe(200);
      expect(resActive.body.meta.total).toBe(1);
      expect(resActive.body.items[0].slug).toBe('msp-activa');

      // Solo suspendidas
      const resSuspended = await request(app.getHttpServer())
        .get('/api/organizations?status=SUSPENDED')
        .set('Authorization', `Bearer ${token}`);

      expect(resSuspended.status).toBe(200);
      expect(resSuspended.body.meta.total).toBe(1);
      expect(resSuspended.body.items[0].slug).toBe('msp-susp');

      // Status inválido responde 400
      const resInvalid = await request(app.getHttpServer())
        .get('/api/organizations?status=INVALID_STATUS')
        .set('Authorization', `Bearer ${token}`);

      expect(resInvalid.status).toBe(400);
    });

    it('búsqueda search: normaliza espacios, busca por name y slug, y escapa %, _ y \\', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      await createDbOrganization({
        name: 'Acme Corp 100% Garantía',
        slug: 'acme-corp',
        type: OrganizationType.MSP,
      });
      await createDbOrganization({
        name: 'Beta_Servicios',
        slug: 'beta-servicios',
        type: OrganizationType.MSP,
      });
      await createDbOrganization({
        name: 'Otras Letras',
        slug: 'otras-letras',
        type: OrganizationType.MSP,
      });

      // ?search= y ?search=    se normalizan a undefined (no dan 400 y devuelven todo)
      const resEmptySearch = await request(app.getHttpServer())
        .get('/api/organizations?search=')
        .set('Authorization', `Bearer ${token}`);
      expect(resEmptySearch.status).toBe(200);
      expect(resEmptySearch.body.meta.total).toBe(3);

      const resSpacesSearch = await request(app.getHttpServer())
        .get('/api/organizations?search=    ')
        .set('Authorization', `Bearer ${token}`);
      expect(resSpacesSearch.status).toBe(200);
      expect(resSpacesSearch.body.meta.total).toBe(3);

      // Búsqueda simple case-insensitive
      const resAcme = await request(app.getHttpServer())
        .get('/api/organizations?search=ACME')
        .set('Authorization', `Bearer ${token}`);
      expect(resAcme.status).toBe(200);
      expect(resAcme.body.meta.total).toBe(1);
      expect(resAcme.body.items[0].slug).toBe('acme-corp');

      // Búsqueda con literal '%' (no debe actuar como comodín SQL universal)
      const resPercent = await request(app.getHttpServer())
        .get('/api/organizations?search=100%')
        .set('Authorization', `Bearer ${token}`);
      expect(resPercent.status).toBe(200);
      expect(resPercent.body.meta.total).toBe(1);
      expect(resPercent.body.items[0].slug).toBe('acme-corp');

      // Búsqueda con literal '_' (no debe actuar como comodín SQL de un solo carácter)
      const resUnderscore = await request(app.getHttpServer())
        .get('/api/organizations?search=Beta_')
        .set('Authorization', `Bearer ${token}`);
      expect(resUnderscore.status).toBe(200);
      expect(resUnderscore.body.meta.total).toBe(1);
      expect(resUnderscore.body.items[0].slug).toBe('beta-servicios');
    });

    it('responde 400 si page o limit son inválidos', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const res0 = await request(app.getHttpServer())
        .get('/api/organizations?page=0')
        .set('Authorization', `Bearer ${token}`);
      expect(res0.status).toBe(400);

      const resLimit101 = await request(app.getHttpServer())
        .get('/api/organizations?limit=101')
        .set('Authorization', `Bearer ${token}`);
      expect(resLimit101.status).toBe(400);

      const resLimit0 = await request(app.getHttpServer())
        .get('/api/organizations?limit=0')
        .set('Authorization', `Bearer ${token}`);
      expect(resLimit0.status).toBe(400);
    });
  });

  describe('GET /api/organizations/:id', () => {
    it('responde 400 si el parámetro :id no es un UUID v4 válido', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const res = await request(app.getHttpServer())
        .get('/api/organizations/123-not-a-uuid')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(400);
    });

    it('responde 200 con detalle de organización activa o suspendida en ámbito', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const mspSuspended = await createDbOrganization({
        name: 'MSP Suspendida Operable en Consulta',
        slug: 'msp-susp-det',
        type: OrganizationType.MSP,
        status: OrganizationStatus.SUSPENDED,
      });

      const res = await request(app.getHttpServer())
        .get(`/api/organizations/${mspSuspended.id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        id: mspSuspended.id,
        name: 'MSP Suspendida Operable en Consulta',
        slug: 'msp-susp-det',
        type: OrganizationType.MSP,
        status: OrganizationStatus.SUSPENDED,
        mspId: null,
        createdAt: mspSuspended.createdAt.toISOString(),
        updatedAt: mspSuspended.updatedAt.toISOString(),
      });
      expect(res.body).not.toHaveProperty('deletedAt');
    });

    it('responde 404 sin auditoría cross-tenant si la organización no existe o fue eliminada', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      // No existe
      const nonExistentId = randomUUID();
      const resNonExistent = await request(app.getHttpServer())
        .get(`/api/organizations/${nonExistentId}`)
        .set('Authorization', `Bearer ${token}`);

      expect(resNonExistent.status).toBe(404);
      expect(resNonExistent.body).toEqual({
        statusCode: 404,
        message: 'Organización no encontrada',
      });

      // Eliminada
      const deletedOrg = await createDbOrganization({
        name: 'Org Eliminada',
        slug: 'org-del-test',
        type: OrganizationType.MSP,
        deletedAt: new Date(),
      });

      const resDeleted = await request(app.getHttpServer())
        .get(`/api/organizations/${deletedOrg.id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(resDeleted.status).toBe(404);
      expect(resDeleted.body).toEqual({
        statusCode: 404,
        message: 'Organización no encontrada',
      });

      // Verificar que NO se emitió auditoría cross-tenant
      const auditRepo = dataSource.getRepository(AuditLog);
      const crossAudits = await auditRepo.findBy({
        action: 'auth.cross_tenant_denied',
      });
      expect(crossAudits).toHaveLength(0);
    });

    it('PLATFORM_ADMIN intentando acceder a una CLIENT responde 404 y audita auth.cross_tenant_denied', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const msp = await createDbOrganization({
        name: 'MSP Padre',
        slug: 'msp-padre',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Cliente Hijo',
        slug: 'cliente-hijo',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });

      const res = await request(app.getHttpServer())
        .get(`/api/organizations/${client.id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        statusCode: 404,
        message: 'Organización no encontrada',
      });

      // Audita auth.cross_tenant_denied
      const auditRepo = dataSource.getRepository(AuditLog);
      const audit = await auditRepo.findOneBy({
        action: 'auth.cross_tenant_denied',
        entityId: client.id,
      });

      expect(audit).not.toBeNull();
      expect(audit?.actorUserId).toBe(admin.id);
      expect(audit?.organizationId).toBeNull();
      expect(audit?.metadata).toEqual({
        attemptedOrganizationId: client.id,
        method: 'GET',
        actorMode: 'PLATFORM',
      });
    });

    it('MSP_ADMIN intentando acceder a otra MSP responde 404 y audita auth.cross_tenant_denied', async () => {
      const myMsp = await createDbOrganization({
        name: 'Mi MSP',
        slug: 'mi-msp-x',
        type: OrganizationType.MSP,
      });

      const user = await createDbUser();
      await createDbMembership({
        userId: user.id,
        organizationId: myMsp.id,
        role: Role.MSP_ADMIN,
      });

      const token = generateBearerToken({
        userId: user.id,
        orgId: myMsp.id,
        mspId: myMsp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      const otherMsp = await createDbOrganization({
        name: 'Otra MSP Competencia',
        slug: 'otra-msp-comp',
        type: OrganizationType.MSP,
      });

      const res = await request(app.getHttpServer())
        .get(`/api/organizations/${otherMsp.id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        statusCode: 404,
        message: 'Organización no encontrada',
      });

      const auditRepo = dataSource.getRepository(AuditLog);
      const audit = await auditRepo.findOneBy({
        action: 'auth.cross_tenant_denied',
        entityId: otherMsp.id,
      });

      expect(audit).not.toBeNull();
      expect(audit?.actorUserId).toBe(user.id);
      expect(audit?.organizationId).toBeNull();
      expect(audit?.metadata).toEqual({
        attemptedOrganizationId: otherMsp.id,
        method: 'GET',
        actorMode: 'MSP',
      });
    });

    it('MSP_ADMIN intentando acceder a CLIENT de otra MSP responde 404 y audita auth.cross_tenant_denied', async () => {
      const myMsp = await createDbOrganization({
        name: 'Mi MSP',
        slug: 'mi-msp-y',
        type: OrganizationType.MSP,
      });

      const user = await createDbUser();
      await createDbMembership({
        userId: user.id,
        organizationId: myMsp.id,
        role: Role.MSP_ADMIN,
      });

      const token = generateBearerToken({
        userId: user.id,
        orgId: myMsp.id,
        mspId: myMsp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      const otherMsp = await createDbOrganization({
        name: 'Otra MSP',
        slug: 'otra-msp-y',
        type: OrganizationType.MSP,
      });
      const foreignClient = await createDbOrganization({
        name: 'Cliente Ajeno',
        slug: 'cliente-ajeno',
        type: OrganizationType.CLIENT,
        mspId: otherMsp.id,
      });

      const res = await request(app.getHttpServer())
        .get(`/api/organizations/${foreignClient.id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        statusCode: 404,
        message: 'Organización no encontrada',
      });

      const auditRepo = dataSource.getRepository(AuditLog);
      const audit = await auditRepo.findOneBy({
        action: 'auth.cross_tenant_denied',
        entityId: foreignClient.id,
      });

      expect(audit).not.toBeNull();
      expect(audit?.actorUserId).toBe(user.id);
      expect(audit?.organizationId).toBeNull();
      expect(audit?.metadata).toEqual({
        attemptedOrganizationId: foreignClient.id,
        method: 'GET',
        actorMode: 'MSP',
      });
    });
  });

  describe('POST /api/organizations - Creación, duplicado, campos prohibidos y auditoría', () => {
    it('PLATFORM_ADMIN: crea MSP con type=MSP, mspId=null, status=ACTIVE y audita organization.created', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const res = await request(app.getHttpServer())
        .post('/api/organizations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: '  Acme Soporte  ',
          slug: '  ACME-Soporte  ',
        });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        name: 'Acme Soporte',
        slug: 'acme-soporte',
        type: OrganizationType.MSP,
        status: OrganizationStatus.ACTIVE,
        mspId: null,
      });
      expect(typeof res.body.id).toBe('string');
      expect(typeof res.body.createdAt).toBe('string');
      expect(typeof res.body.updatedAt).toBe('string');
      expect(res.body).not.toHaveProperty('deletedAt');

      const auditRepo = dataSource.getRepository(AuditLog);
      const audit = await auditRepo.findOneBy({
        action: 'organization.created',
        entityId: res.body.id as string,
      });

      expect(audit).not.toBeNull();
      expect(audit?.entityType).toBe('Organization');
      expect(audit?.actorUserId).toBe(admin.id);
      expect(audit?.organizationId).toBe(res.body.id);
      expect(audit?.metadata).toEqual({
        type: OrganizationType.MSP,
        mspId: null,
      });
    });

    it('MSP_ADMIN: crea CLIENT con type=CLIENT, mspId=actor.mspId, status=ACTIVE y audita organization.created', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Propietaria',
        slug: 'msp-propietaria',
        type: OrganizationType.MSP,
      });

      const user = await createDbUser();
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const token = generateBearerToken({
        userId: user.id,
        orgId: msp.id,
        mspId: msp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      const res = await request(app.getHttpServer())
        .post('/api/organizations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Cliente Nuevo',
          slug: 'cliente-nuevo',
        });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        name: 'Cliente Nuevo',
        slug: 'cliente-nuevo',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId: msp.id,
      });

      const auditRepo = dataSource.getRepository(AuditLog);
      const audit = await auditRepo.findOneBy({
        action: 'organization.created',
        entityId: res.body.id as string,
      });

      expect(audit).not.toBeNull();
      expect(audit?.actorUserId).toBe(user.id);
      expect(audit?.organizationId).toBe(res.body.id);
      expect(audit?.metadata).toEqual({
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });
    });

    it('responde 409 si el slug ya está en uso por una organización activa o eliminada lógicamente', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      await createDbOrganization({
        name: 'Existente Activa',
        slug: 'slug-ocupado',
        type: OrganizationType.MSP,
      });

      await createDbOrganization({
        name: 'Existente Eliminada',
        slug: 'slug-eliminado',
        type: OrganizationType.MSP,
        deletedAt: new Date(),
      });

      const resActive = await request(app.getHttpServer())
        .post('/api/organizations')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Nueva', slug: 'SLUG-OCUPADO' });

      expect(resActive.status).toBe(409);
      expect(resActive.body).toEqual({
        statusCode: 409,
        message: 'El slug ya está en uso',
      });

      const resDeleted = await request(app.getHttpServer())
        .post('/api/organizations')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Nueva', slug: 'slug-eliminado' });

      expect(resDeleted.status).toBe(409);
      expect(resDeleted.body).toEqual({
        statusCode: 409,
        message: 'El slug ya está en uso',
      });
    });

    it('responde 400 si se envían campos prohibidos (type, mspId, status, deletedAt)', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const prohibitedPayloads = [
        { name: 'Org Test', slug: 'org-test-1', type: OrganizationType.CLIENT },
        { name: 'Org Test', slug: 'org-test-2', mspId: randomUUID() },
        {
          name: 'Org Test',
          slug: 'org-test-3',
          status: OrganizationStatus.SUSPENDED,
        },
        {
          name: 'Org Test',
          slug: 'org-test-4',
          deletedAt: new Date().toISOString(),
        },
      ];

      for (const payload of prohibitedPayloads) {
        const res = await request(app.getHttpServer())
          .post('/api/organizations')
          .set('Authorization', `Bearer ${token}`)
          .send(payload);

        expect(res.status).toBe(400);
      }
    });

    it('responde 400 ante name con caracteres de control o slug inválido', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const resCtrl = await request(app.getHttpServer())
        .post('/api/organizations')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Acme\tCorp', slug: 'acme-corp' });
      expect(resCtrl.status).toBe(400);

      const resBadSlug = await request(app.getHttpServer())
        .post('/api/organizations')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Acme Corp', slug: 'acme--corp' });
      expect(resBadSlug.status).toBe(400);
    });
  });

  describe('PATCH /api/organizations/:id - Edición, no-op, validaciones, duplicado y auditoría', () => {
    it('PLATFORM_ADMIN: edita name, slug y ambos de una MSP y audita organization.updated con metadata exacta', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const msp = await createDbOrganization({
        name: 'Acme Inicial',
        slug: 'acme-inicial',
        type: OrganizationType.MSP,
      });

      // 1. Editar solo name
      const resName = await request(app.getHttpServer())
        .patch(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: '  Acme Editada  ' });

      expect(resName.status).toBe(200);
      expect(resName.body).toMatchObject({
        id: msp.id,
        name: 'Acme Editada',
        slug: 'acme-inicial',
      });

      // 2. Editar solo slug
      const resSlug = await request(app.getHttpServer())
        .patch(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ slug: '  ACME-Editada  ' });

      expect(resSlug.status).toBe(200);
      expect(resSlug.body).toMatchObject({
        id: msp.id,
        name: 'Acme Editada',
        slug: 'acme-editada',
      });

      // 3. Editar ambos
      const resBoth = await request(app.getHttpServer())
        .patch(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Acme Final', slug: 'acme-final' });

      expect(resBoth.status).toBe(200);
      expect(resBoth.body).toMatchObject({
        id: msp.id,
        name: 'Acme Final',
        slug: 'acme-final',
      });

      const auditRepo = dataSource.getRepository(AuditLog);
      const audits = await auditRepo.find({
        where: {
          action: 'organization.updated',
          entityId: msp.id,
        },
        order: { createdAt: 'ASC' },
      });

      expect(audits).toHaveLength(3);
      expect(audits[0]?.metadata).toEqual({
        changedFields: ['name'],
        previousName: 'Acme Inicial',
        previousSlug: 'acme-inicial',
      });
      expect(audits[1]?.metadata).toEqual({
        changedFields: ['slug'],
        previousName: 'Acme Editada',
        previousSlug: 'acme-inicial',
      });
      expect(audits[2]?.metadata).toEqual({
        changedFields: ['name', 'slug'],
        previousName: 'Acme Editada',
        previousSlug: 'acme-editada',
      });
    });

    it('MSP_ADMIN: puede editar su propia MSP activa y una CLIENT SUSPENDED de su MSP', async () => {
      const msp = await createDbOrganization({
        name: 'Mi MSP',
        slug: 'mi-msp-edit',
        type: OrganizationType.MSP,
      });
      const suspendedClient = await createDbOrganization({
        name: 'Cliente Suspendido',
        slug: 'cliente-susp-edit',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });

      const user = await createDbUser();
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const token = generateBearerToken({
        userId: user.id,
        orgId: msp.id,
        mspId: msp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      const resOwnMsp = await request(app.getHttpServer())
        .patch(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Mi MSP Renombrada' });

      expect(resOwnMsp.status).toBe(200);
      expect(resOwnMsp.body.name).toBe('Mi MSP Renombrada');

      const resClient = await request(app.getHttpServer())
        .patch(`/api/organizations/${suspendedClient.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Cliente Suspendido Editado' });

      expect(resClient.status).toBe(200);
      expect(resClient.body.name).toBe('Cliente Suspendido Editado');
      expect(resClient.body.status).toBe(OrganizationStatus.SUSPENDED);
    });

    it('no-op: si el valor enviado es igual al actual, responde 200 sin generar auditoría', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const msp = await createDbOrganization({
        name: 'Acme Sin Cambios',
        slug: 'acme-sin-cambios',
        type: OrganizationType.MSP,
      });

      const res = await request(app.getHttpServer())
        .patch(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: '  Acme Sin Cambios  ', slug: 'ACME-SIN-CAMBIOS' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: msp.id,
        name: 'Acme Sin Cambios',
        slug: 'acme-sin-cambios',
      });

      const auditRepo = dataSource.getRepository(AuditLog);
      const audits = await auditRepo.findBy({
        action: 'organization.updated',
        entityId: msp.id,
      });
      expect(audits).toHaveLength(0);
    });

    it('rechaza body vacío {}, valores null, campos prohibidos y UUID malformado con 400', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const msp = await createDbOrganization({
        name: 'Acme Validaciones',
        slug: 'acme-validaciones',
        type: OrganizationType.MSP,
      });

      const resEmpty = await request(app.getHttpServer())
        .patch(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(resEmpty.status).toBe(400);
      expect(resEmpty.body.message).toBe(
        'Debe indicar al menos un campo editable',
      );

      const resNullName = await request(app.getHttpServer())
        .patch(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: null });
      expect(resNullName.status).toBe(400);

      const resNullSlug = await request(app.getHttpServer())
        .patch(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ slug: null });
      expect(resNullSlug.status).toBe(400);

      const prohibitedPayloads = [
        { name: 'Nuevo', type: OrganizationType.CLIENT },
        { name: 'Nuevo', mspId: randomUUID() },
        { name: 'Nuevo', status: OrganizationStatus.SUSPENDED },
        { name: 'Nuevo', deletedAt: new Date().toISOString() },
      ];

      for (const payload of prohibitedPayloads) {
        const res = await request(app.getHttpServer())
          .patch(`/api/organizations/${msp.id}`)
          .set('Authorization', `Bearer ${token}`)
          .send(payload);
        expect(res.status).toBe(400);
      }

      const resBadUuid = await request(app.getHttpServer())
        .patch('/api/organizations/no-es-uuid')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Valido' });
      expect(resBadUuid.status).toBe(400);
    });

    it('responde 409 si el nuevo slug ya está en uso por otra organización (activa o eliminada)', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const msp = await createDbOrganization({
        name: 'Acme Uno',
        slug: 'acme-uno-edit',
        type: OrganizationType.MSP,
      });
      await createDbOrganization({
        name: 'Acme Dos',
        slug: 'acme-dos-ocupado',
        type: OrganizationType.MSP,
      });
      await createDbOrganization({
        name: 'Acme Tres Eliminada',
        slug: 'acme-tres-eliminado',
        type: OrganizationType.MSP,
        deletedAt: new Date(),
      });

      const resActive = await request(app.getHttpServer())
        .patch(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ slug: 'acme-dos-ocupado' });

      expect(resActive.status).toBe(409);
      expect(resActive.body).toEqual({
        statusCode: 409,
        message: 'El slug ya está en uso',
      });

      const resDeleted = await request(app.getHttpServer())
        .patch(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ slug: 'acme-tres-eliminado' });

      expect(resDeleted.status).toBe(409);
      expect(resDeleted.body).toEqual({
        statusCode: 409,
        message: 'El slug ya está en uso',
      });
    });
  });

  describe('POST /api/organizations/:id/suspend (CLIENT) - Suspensión, idempotencia, 403, revocación y auditoría', () => {
    async function createDbRefreshToken(params: {
      userId: string;
      organizationId: string | null;
      revokedAt?: Date | null;
    }): Promise<RefreshToken> {
      const repo = dataSource.getRepository(RefreshToken);
      return await repo.save(
        repo.create({
          id: randomUUID(),
          userId: params.userId,
          organizationId: params.organizationId,
          familyId: randomUUID(),
          tokenHash: `hash-${randomUUID()}`,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          revokedAt: params.revokedAt ?? null,
        }),
      );
    }

    it('MSP_ADMIN: suspende CLIENT activa (HTTP 200), revoca sesiones de la CLIENT y audita organization.suspended', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Suspender',
        slug: 'msp-suspender',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client A Suspender',
        slug: 'client-a-suspender',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });
      const otherClient = await createDbOrganization({
        name: 'Client B Activo',
        slug: 'client-b-activo',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });

      const mspAdmin = await createDbUser();
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const clientUser = await createDbUser();
      await createDbMembership({
        userId: clientUser.id,
        organizationId: client.id,
        role: Role.CLIENT_USER,
      });

      const token = generateBearerToken({
        userId: mspAdmin.id,
        orgId: msp.id,
        mspId: msp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      const clientRefresh1 = await createDbRefreshToken({
        userId: clientUser.id,
        organizationId: client.id,
      });
      const clientRefresh2 = await createDbRefreshToken({
        userId: clientUser.id,
        organizationId: client.id,
      });
      const pendingToken = await createDbRefreshToken({
        userId: clientUser.id,
        organizationId: null,
      });
      const otherClientToken = await createDbRefreshToken({
        userId: mspAdmin.id,
        organizationId: otherClient.id,
      });

      const res = await request(app.getHttpServer())
        .post(`/api/organizations/${client.id}/suspend`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: client.id,
        status: OrganizationStatus.SUSPENDED,
      });

      const refreshRepo = dataSource.getRepository(RefreshToken);
      const updated1 = await refreshRepo.findOneBy({ id: clientRefresh1.id });
      const updated2 = await refreshRepo.findOneBy({ id: clientRefresh2.id });
      const updatedPending = await refreshRepo.findOneBy({
        id: pendingToken.id,
      });
      const untouchedOther = await refreshRepo.findOneBy({
        id: otherClientToken.id,
      });

      expect(updated1?.revokedAt).not.toBeNull();
      expect(updated2?.revokedAt).not.toBeNull();
      // clientUser no tiene otra organización seleccionable -> su token pendiente también se revoca
      expect(updatedPending?.revokedAt).not.toBeNull();
      expect(untouchedOther?.revokedAt).toBeNull();

      const auditRepo = dataSource.getRepository(AuditLog);
      const audit = await auditRepo.findOneBy({
        action: 'organization.suspended',
        entityId: client.id,
      });

      expect(audit).not.toBeNull();
      expect(audit?.actorUserId).toBe(mspAdmin.id);
      expect(audit?.organizationId).toBe(client.id);
      expect(audit?.metadata).toEqual({
        previousStatus: OrganizationStatus.ACTIVE,
        affectedClients: 0,
        revokedTenantSessions: 2,
        revokedPendingSessions: 1,
      });
    });

    it('idempotencia: repetir suspend sobre CLIENT ya SUSPENDED responde 200 sin auditoría adicional', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Idemp',
        slug: 'msp-idemp',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client Ya Suspendido',
        slug: 'client-ya-suspendido',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });

      const mspAdmin = await createDbUser();
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const token = generateBearerToken({
        userId: mspAdmin.id,
        orgId: msp.id,
        mspId: msp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      const res = await request(app.getHttpServer())
        .post(`/api/organizations/${client.id}/suspend`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: client.id,
        status: OrganizationStatus.SUSPENDED,
      });

      const auditRepo = dataSource.getRepository(AuditLog);
      const audits = await auditRepo.findBy({
        action: 'organization.suspended',
        entityId: client.id,
      });
      expect(audits).toHaveLength(0);
    });

    it('MSP_ADMIN intentando suspender su propia MSP responde 403 Acceso denegado', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Propia',
        slug: 'msp-propia-susp',
        type: OrganizationType.MSP,
      });

      const mspAdmin = await createDbUser();
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const token = generateBearerToken({
        userId: mspAdmin.id,
        orgId: msp.id,
        mspId: msp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      const res = await request(app.getHttpServer())
        .post(`/api/organizations/${msp.id}/suspend`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        statusCode: 403,
        message: 'Acceso denegado',
      });
    });

    it('responde 400 si el parámetro :id no es un UUID v4 válido', async () => {
      const msp = await createDbOrganization({
        name: 'MSP UUID',
        slug: 'msp-uuid-susp',
        type: OrganizationType.MSP,
      });
      const mspAdmin = await createDbUser();
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const token = generateBearerToken({
        userId: mspAdmin.id,
        orgId: msp.id,
        mspId: msp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      const res = await request(app.getHttpServer())
        .post('/api/organizations/no-uuid/suspend')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(400);
    });
  });

  describe('POST /api/organizations/:id/suspend (MSP) - Conjunto afectado, sin cascada de status y revocación condicional', () => {
    async function createDbRefreshToken(params: {
      userId: string;
      organizationId: string | null;
      revokedAt?: Date | null;
    }): Promise<RefreshToken> {
      const repo = dataSource.getRepository(RefreshToken);
      return await repo.save(
        repo.create({
          id: randomUUID(),
          userId: params.userId,
          organizationId: params.organizationId,
          familyId: randomUUID(),
          tokenHash: `hash-${randomUUID()}`,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          revokedAt: params.revokedAt ?? null,
        }),
      );
    }

    it('PLATFORM_ADMIN: suspende MSP sin cambiar status de sus CLIENTs, revoca tokens del conjunto afectado y revoca pendientes condicionalmente', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const msp = await createDbOrganization({
        name: 'MSP A Suspender',
        slug: 'msp-a-suspender',
        type: OrganizationType.MSP,
      });
      const clientActive = await createDbOrganization({
        name: 'Client Activa Hija',
        slug: 'client-activa-hija',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId: msp.id,
      });
      const clientDeleted = await createDbOrganization({
        name: 'Client Eliminada Hija',
        slug: 'client-eliminada-hija',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId: msp.id,
        deletedAt: new Date(),
      });
      const otherActiveMsp = await createDbOrganization({
        name: 'Otra MSP Activa',
        slug: 'otra-msp-activa',
        type: OrganizationType.MSP,
        status: OrganizationStatus.ACTIVE,
      });

      // Usuario 1: solo tiene membership en clientActive -> su token pendiente debe revocarse
      const userOnlyThisMsp = await createDbUser();
      await createDbMembership({
        userId: userOnlyThisMsp.id,
        organizationId: clientActive.id,
        role: Role.CLIENT_USER,
      });

      // Usuario 2: tiene membership en msp y también en otherActiveMsp -> su token pendiente debe sobrevivir
      const userMultiMsp = await createDbUser();
      await createDbMembership({
        userId: userMultiMsp.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      await createDbMembership({
        userId: userMultiMsp.id,
        organizationId: otherActiveMsp.id,
        role: Role.MSP_ADMIN,
      });

      const mspToken = await createDbRefreshToken({
        userId: userMultiMsp.id,
        organizationId: msp.id,
      });
      const clientToken = await createDbRefreshToken({
        userId: userOnlyThisMsp.id,
        organizationId: clientActive.id,
      });
      const deletedClientResidualToken = await createDbRefreshToken({
        userId: userOnlyThisMsp.id,
        organizationId: clientDeleted.id,
      });
      const pendingRevocableToken = await createDbRefreshToken({
        userId: userOnlyThisMsp.id,
        organizationId: null,
      });
      const pendingSurvivingToken = await createDbRefreshToken({
        userId: userMultiMsp.id,
        organizationId: null,
      });

      const res = await request(app.getHttpServer())
        .post(`/api/organizations/${msp.id}/suspend`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: msp.id,
        status: OrganizationStatus.SUSPENDED,
      });

      // Verificar que las CLIENTs conservan su status ACTIVE (sin cascada)
      const orgRepo = dataSource.getRepository(Organization);
      const reloadedClientActive = await orgRepo.findOneBy({
        id: clientActive.id,
      });
      expect(reloadedClientActive?.status).toBe(OrganizationStatus.ACTIVE);

      // Verificar revocación de tokens
      const refreshRepo = dataSource.getRepository(RefreshToken);
      expect(
        (await refreshRepo.findOneBy({ id: mspToken.id }))?.revokedAt,
      ).not.toBeNull();
      expect(
        (await refreshRepo.findOneBy({ id: clientToken.id }))?.revokedAt,
      ).not.toBeNull();
      expect(
        (await refreshRepo.findOneBy({ id: deletedClientResidualToken.id }))
          ?.revokedAt,
      ).not.toBeNull();
      expect(
        (await refreshRepo.findOneBy({ id: pendingRevocableToken.id }))
          ?.revokedAt,
      ).not.toBeNull();
      expect(
        (await refreshRepo.findOneBy({ id: pendingSurvivingToken.id }))
          ?.revokedAt,
      ).toBeNull();

      // Verificar auditoría
      const auditRepo = dataSource.getRepository(AuditLog);
      const audit = await auditRepo.findOneBy({
        action: 'organization.suspended',
        entityId: msp.id,
      });
      expect(audit).not.toBeNull();
      expect(audit?.metadata).toEqual({
        previousStatus: OrganizationStatus.ACTIVE,
        affectedClients: 2, // clientActive + clientDeleted
        revokedTenantSessions: 3,
        revokedPendingSessions: 1,
      });

      // Idempotencia: repetir suspend no genera auditoría adicional
      const resIdemp = await request(app.getHttpServer())
        .post(`/api/organizations/${msp.id}/suspend`)
        .set('Authorization', `Bearer ${token}`);
      expect(resIdemp.status).toBe(200);

      const allAudits = await auditRepo.findBy({
        action: 'organization.suspended',
        entityId: msp.id,
      });
      expect(allAudits).toHaveLength(1);
    });
  });

  describe('POST /api/organizations/:id/reactivate - Reactivación, idempotencia, 401/403 y no cascada', () => {
    it('PLATFORM_ADMIN: reactiva MSP suspendida sin reactivar en cascada CLIENT suspendida ni revivir tokens revocados', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const token = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const msp = await createDbOrganization({
        name: 'MSP Reactivar',
        slug: 'msp-reactivar',
        type: OrganizationType.MSP,
        status: OrganizationStatus.SUSPENDED,
      });
      const suspendedClient = await createDbOrganization({
        name: 'Client Sigue Suspendida',
        slug: 'client-sigue-suspendida',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });

      const revokedTokenRepo = dataSource.getRepository(RefreshToken);
      const revokedToken = await revokedTokenRepo.save(
        revokedTokenRepo.create({
          id: randomUUID(),
          userId: admin.id,
          organizationId: msp.id,
          familyId: randomUUID(),
          tokenHash: `hash-${randomUUID()}`,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          revokedAt: new Date(),
        }),
      );

      const res = await request(app.getHttpServer())
        .post(`/api/organizations/${msp.id}/reactivate`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: msp.id,
        status: OrganizationStatus.ACTIVE,
      });

      // Sin cascada: la CLIENT suspendida sigue SUSPENDED
      const orgRepo = dataSource.getRepository(Organization);
      const reloadedClient = await orgRepo.findOneBy({
        id: suspendedClient.id,
      });
      expect(reloadedClient?.status).toBe(OrganizationStatus.SUSPENDED);

      // No revive familias/tokens revocados
      const reloadedToken = await revokedTokenRepo.findOneBy({
        id: revokedToken.id,
      });
      expect(reloadedToken?.revokedAt).not.toBeNull();

      // Auditoría
      const auditRepo = dataSource.getRepository(AuditLog);
      const audit = await auditRepo.findOneBy({
        action: 'organization.reactivated',
        entityId: msp.id,
      });
      expect(audit).not.toBeNull();
      expect(audit?.metadata).toEqual({
        previousStatus: OrganizationStatus.SUSPENDED,
      });

      // Idempotencia: repetir reactivate sobre ACTIVE responde 200 sin auditar de nuevo
      const resIdemp = await request(app.getHttpServer())
        .post(`/api/organizations/${msp.id}/reactivate`)
        .set('Authorization', `Bearer ${token}`);
      expect(resIdemp.status).toBe(200);

      const audits = await auditRepo.findBy({
        action: 'organization.reactivated',
        entityId: msp.id,
      });
      expect(audits).toHaveLength(1);
    });

    it('MSP_ADMIN: reactiva CLIENT suspendida de su MSP y audita organization.reactivated', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Activa React',
        slug: 'msp-activa-react',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client Reactivar',
        slug: 'client-reactivar',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });

      const mspAdmin = await createDbUser();
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const token = generateBearerToken({
        userId: mspAdmin.id,
        orgId: msp.id,
        mspId: msp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      const res = await request(app.getHttpServer())
        .post(`/api/organizations/${client.id}/reactivate`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: client.id,
        status: OrganizationStatus.ACTIVE,
      });

      const auditRepo = dataSource.getRepository(AuditLog);
      const audit = await auditRepo.findOneBy({
        action: 'organization.reactivated',
        entityId: client.id,
      });
      expect(audit).not.toBeNull();
      expect(audit?.metadata).toEqual({
        previousStatus: OrganizationStatus.SUSPENDED,
      });
    });

    it('MSP_ADMIN intentando reactivar su propia MSP responde 403 Acceso denegado', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Propia React',
        slug: 'msp-propia-react',
        type: OrganizationType.MSP,
      });

      const mspAdmin = await createDbUser();
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const token = generateBearerToken({
        userId: mspAdmin.id,
        orgId: msp.id,
        mspId: msp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      const res = await request(app.getHttpServer())
        .post(`/api/organizations/${msp.id}/reactivate`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        statusCode: 403,
        message: 'Acceso denegado',
      });
    });

    it('responde 401 si el contexto MSP dejó de ser válido (membership desactivada)', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Invalida',
        slug: 'msp-invalida-react',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client Contexto Invalido',
        slug: 'client-ctx-invalido',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });

      const mspAdmin = await createDbUser();
      const membership = await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
        isActive: true,
      });

      const token = generateBearerToken({
        userId: mspAdmin.id,
        orgId: msp.id,
        mspId: msp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      // Desactivar membership después de emitir el token
      await dataSource
        .getRepository(Membership)
        .update({ id: membership.id }, { isActive: false });

      const res = await request(app.getHttpServer())
        .post(`/api/organizations/${client.id}/reactivate`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    });
  });

  describe('DELETE /api/organizations/:id', () => {
    it('PLATFORM_ADMIN elimina MSP sin CLIENTs activas ni memberships, revoca tokens del ámbito y conserva slug reservado', async () => {
      const admin = await createDbUser({ platformRole: Role.PLATFORM_ADMIN });
      const msp = await createDbOrganization({
        name: 'MSP Eliminable',
        slug: 'msp-eliminable',
        type: OrganizationType.MSP,
        status: OrganizationStatus.SUSPENDED,
      });
      // Una CLIENT ya eliminada lógicamente no bloquea la baja de la MSP, pero sus tokens residuales se revocan
      const deletedClient = await createDbOrganization({
        name: 'Client Ya Eliminada',
        slug: 'client-ya-eliminada',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
        deletedAt: new Date('2026-11-20T00:00:00.000Z'),
      });

      const user = await createDbUser();
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
        isActive: false,
      });

      const tokenRepo = dataSource.getRepository(RefreshToken);
      const mspRefreshToken = await tokenRepo.save(
        tokenRepo.create({
          id: randomUUID(),
          userId: user.id,
          organizationId: msp.id,
          familyId: randomUUID(),
          tokenHash: 'hash-msp-del-1',
          expiresAt: new Date(Date.now() + 60_000),
        }),
      );
      const deletedClientResidualToken = await tokenRepo.save(
        tokenRepo.create({
          id: randomUUID(),
          userId: user.id,
          organizationId: deletedClient.id,
          familyId: randomUUID(),
          tokenHash: 'hash-client-residual-1',
          expiresAt: new Date(Date.now() + 60_000),
        }),
      );
      const pendingToken = await tokenRepo.save(
        tokenRepo.create({
          id: randomUUID(),
          userId: user.id,
          organizationId: null,
          familyId: randomUUID(),
          tokenHash: 'hash-pending-del-1',
          expiresAt: new Date(Date.now() + 60_000),
        }),
      );

      const adminToken = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const deleteRes = await request(app.getHttpServer())
        .delete(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(deleteRes.status).toBe(204);
      expect(deleteRes.text).toBe('');

      const persisted = await dataSource
        .getRepository(Organization)
        .findOne({ where: { id: msp.id }, withDeleted: true });
      expect(persisted?.deletedAt).not.toBeNull();

      const updatedMspToken = await tokenRepo.findOneBy({
        id: mspRefreshToken.id,
      });
      const updatedClientToken = await tokenRepo.findOneBy({
        id: deletedClientResidualToken.id,
      });
      const updatedPendingToken = await tokenRepo.findOneBy({
        id: pendingToken.id,
      });
      expect(updatedMspToken?.revokedAt).not.toBeNull();
      expect(updatedClientToken?.revokedAt).not.toBeNull();
      expect(updatedPendingToken?.revokedAt).toBeNull();

      const audit = await dataSource.getRepository(AuditLog).findOneBy({
        action: 'organization.deleted',
        entityId: msp.id,
      });
      expect(audit).not.toBeNull();
      expect(audit?.metadata).toEqual({
        previousStatus: OrganizationStatus.SUSPENDED,
      });

      // El detalle responde 404 tras la baja lógica
      const getRes = await request(app.getHttpServer())
        .get(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(getRes.status).toBe(404);

      // El slug sigue reservado
      const reuseRes = await request(app.getHttpServer())
        .post('/api/organizations')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Otra MSP', slug: 'msp-eliminable' });
      expect(reuseRes.status).toBe(409);
      expect(reuseRes.body).toEqual({
        statusCode: 409,
        message: 'El slug ya está en uso',
      });
    });

    it('PLATFORM_ADMIN bloqueado con 409 si la MSP tiene CLIENTs no eliminadas (prevalece sobre memberships activas)', async () => {
      const admin = await createDbUser({ platformRole: Role.PLATFORM_ADMIN });
      const msp = await createDbOrganization({
        name: 'MSP Con Client',
        slug: 'msp-con-client-del',
        type: OrganizationType.MSP,
      });
      await createDbOrganization({
        name: 'Client Suspendida',
        slug: 'client-suspendida-del',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });
      const user = await createDbUser();
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
        isActive: true,
      });

      const adminToken = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const res = await request(app.getHttpServer())
        .delete(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        statusCode: 409,
        message:
          'No se puede eliminar la organización porque tiene empresas cliente asociadas',
      });

      const persisted = await dataSource
        .getRepository(Organization)
        .findOne({ where: { id: msp.id }, withDeleted: true });
      expect(persisted?.deletedAt).toBeNull();
    });

    it('PLATFORM_ADMIN bloqueado con 409 si la MSP tiene memberships activas en una CLIENT eliminada', async () => {
      const admin = await createDbUser({ platformRole: Role.PLATFORM_ADMIN });
      const msp = await createDbOrganization({
        name: 'MSP Con Membership Residual',
        slug: 'msp-membership-residual',
        type: OrganizationType.MSP,
      });
      const deletedClient = await createDbOrganization({
        name: 'Client Eliminada Con Memb',
        slug: 'client-elim-con-memb',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
        deletedAt: new Date('2026-11-20T00:00:00.000Z'),
      });
      const user = await createDbUser();
      await createDbMembership({
        userId: user.id,
        organizationId: deletedClient.id,
        role: Role.CLIENT_USER,
        isActive: true,
      });

      const adminToken = generateBearerToken({
        userId: admin.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
      });

      const res = await request(app.getHttpServer())
        .delete(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        statusCode: 409,
        message:
          'No se puede eliminar la organización porque tiene memberships activas',
      });
    });

    it('MSP_ADMIN elimina CLIENT sin memberships activas (inactivas no bloquean) y revoca sus tokens', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Padre Delete',
        slug: 'msp-padre-delete',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client Eliminable',
        slug: 'client-eliminable',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId: msp.id,
      });

      const mspAdmin = await createDbUser();
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const clientUser = await createDbUser();
      await createDbMembership({
        userId: clientUser.id,
        organizationId: client.id,
        role: Role.CLIENT_USER,
        isActive: false,
      });

      const tokenRepo = dataSource.getRepository(RefreshToken);
      const clientToken = await tokenRepo.save(
        tokenRepo.create({
          id: randomUUID(),
          userId: clientUser.id,
          organizationId: client.id,
          familyId: randomUUID(),
          tokenHash: 'hash-client-del-1',
          expiresAt: new Date(Date.now() + 60_000),
        }),
      );
      const pendingToken = await tokenRepo.save(
        tokenRepo.create({
          id: randomUUID(),
          userId: clientUser.id,
          organizationId: null,
          familyId: randomUUID(),
          tokenHash: 'hash-client-pending-del-1',
          expiresAt: new Date(Date.now() + 60_000),
        }),
      );

      const mspToken = generateBearerToken({
        userId: mspAdmin.id,
        orgId: msp.id,
        mspId: msp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      const res = await request(app.getHttpServer())
        .delete(`/api/organizations/${client.id}`)
        .set('Authorization', `Bearer ${mspToken}`);

      expect(res.status).toBe(204);
      expect(res.text).toBe('');

      const persisted = await dataSource
        .getRepository(Organization)
        .findOne({ where: { id: client.id }, withDeleted: true });
      expect(persisted?.deletedAt).not.toBeNull();

      const updatedClientToken = await tokenRepo.findOneBy({
        id: clientToken.id,
      });
      const updatedPendingToken = await tokenRepo.findOneBy({
        id: pendingToken.id,
      });
      expect(updatedClientToken?.revokedAt).not.toBeNull();
      expect(updatedPendingToken?.revokedAt).toBeNull();

      const audit = await dataSource.getRepository(AuditLog).findOneBy({
        action: 'organization.deleted',
        entityId: client.id,
      });
      expect(audit).not.toBeNull();
      expect(audit?.metadata).toEqual({
        previousStatus: OrganizationStatus.ACTIVE,
      });
    });

    it('MSP_ADMIN bloqueado con 409 al intentar eliminar CLIENT con memberships activas', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Padre Blocked',
        slug: 'msp-padre-blocked',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client Con Memb Activa',
        slug: 'client-con-memb-activa',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });

      const mspAdmin = await createDbUser();
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const clientUser = await createDbUser();
      await createDbMembership({
        userId: clientUser.id,
        organizationId: client.id,
        role: Role.CLIENT_ADMIN,
        isActive: true,
      });

      const mspToken = generateBearerToken({
        userId: mspAdmin.id,
        orgId: msp.id,
        mspId: msp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      const res = await request(app.getHttpServer())
        .delete(`/api/organizations/${client.id}`)
        .set('Authorization', `Bearer ${mspToken}`);

      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        statusCode: 409,
        message:
          'No se puede eliminar la organización porque tiene memberships activas',
      });
    });

    it('MSP_ADMIN intentando eliminar su propia MSP responde 403 Acceso denegado', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Propia Delete',
        slug: 'msp-propia-delete',
        type: OrganizationType.MSP,
      });

      const mspAdmin = await createDbUser();
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const mspToken = generateBearerToken({
        userId: mspAdmin.id,
        orgId: msp.id,
        mspId: msp.id,
        role: Role.MSP_ADMIN,
        platformRole: null,
      });

      const res = await request(app.getHttpServer())
        .delete(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${mspToken}`);

      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        statusCode: 403,
        message: 'Acceso denegado',
      });
    });
  });
});
