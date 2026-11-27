import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AuditLog } from '../src/database/entities/audit-log.entity.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../src/database/entities/enums.js';
import { Membership } from '../src/database/entities/membership.entity.js';
import { Organization } from '../src/database/entities/organization.entity.js';
import { User } from '../src/database/entities/user.entity.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import { truncateAll } from './helpers/test-db.js';

describe('Users Endpoints (e2e) - GET /api/users & GET /api/users/:id', () => {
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
    name: string;
    slug: string;
    type: OrganizationType;
    status?: OrganizationStatus;
    mspId?: string | null;
  }): Promise<Organization> {
    const repo = dataSource.getRepository(Organization);
    return repo.save(
      repo.create({
        id: randomUUID(),
        name: params.name,
        slug: params.slug,
        type: params.type,
        status: params.status ?? OrganizationStatus.ACTIVE,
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

  describe('GET /api/users', () => {
    it('MSP_ADMIN lista miembros de su MSP ordenados por fullName ASC y sin exponer campos sensibles', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Uno',
        slug: 'msp-uno',
        type: OrganizationType.MSP,
      });

      const admin = await createDbUser({
        email: 'admin@msp1.com',
        fullName: 'Carlos Admin',
      });
      const tech = await createDbUser({
        email: 'ana@msp1.com',
        fullName: 'Ana Técnica',
      });
      const inactiveMember = await createDbUser({
        email: 'bruno@msp1.com',
        fullName: 'Bruno Inactivo',
      });
      const deletedUser = await createDbUser({
        email: 'deleted@msp1.com',
        fullName: 'Aaa Eliminado',
        deletedAt: new Date(),
      });

      await createDbMembership({
        userId: admin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      await createDbMembership({
        userId: tech.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
      });
      await createDbMembership({
        userId: inactiveMember.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
        isActive: false,
      });
      await createDbMembership({
        userId: deletedUser.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
      });

      const token = signAccessToken({
        user: admin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      const res = await request(app.getHttpServer())
        .get('/api/users')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body.meta).toEqual({
        page: 1,
        limit: 20,
        total: 3,
        totalPages: 1,
      });
      expect(res.body.items.map((i: { fullName: string }) => i.fullName)).toEqual([
        'Ana Técnica',
        'Bruno Inactivo',
        'Carlos Admin',
      ]);

      const first = res.body.items[0];
      expect(first).toMatchObject({
        id: tech.id,
        email: 'ana@msp1.com',
        fullName: 'Ana Técnica',
        userIsActive: true,
        membership: {
          organizationId: msp.id,
          role: Role.MSP_TECHNICIAN,
          isActive: true,
        },
      });
      expect(first.passwordHash).toBeUndefined();
      expect(first.sessionVersion).toBeUndefined();
      expect(first.deletedAt).toBeUndefined();
    });

    it('soporta filtros por role, isActive, paginación y búsqueda escapada (%, _, \\ y espacios)', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Search',
        slug: 'msp-search',
        type: OrganizationType.MSP,
      });
      const admin = await createDbUser({
        email: 'admin@search.com',
        fullName: 'Admin',
      });
      const special1 = await createDbUser({
        email: '100%_dev@search.com',
        fullName: 'Dev 100%_test\\one',
      });
      const special2 = await createDbUser({
        email: '1000dev@search.com',
        fullName: 'Dev 1000test',
      });

      await createDbMembership({
        userId: admin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      await createDbMembership({
        userId: special1.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
        isActive: false,
      });
      await createDbMembership({
        userId: special2.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
        isActive: true,
      });

      const token = signAccessToken({
        user: admin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      // Búsqueda con caracteres especiales escapados: solo debe coincidir special1
      const searchRes = await request(app.getHttpServer())
        .get('/api/users')
        .query({ search: '100%_test\\one' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(searchRes.body.items).toHaveLength(1);
      expect(searchRes.body.items[0].id).toBe(special1.id);

      // Búsqueda con solo espacios se normaliza a undefined (retorna todos)
      const blankSearchRes = await request(app.getHttpServer())
        .get('/api/users')
        .query({ search: '   ' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(blankSearchRes.body.meta.total).toBe(3);

      // Filtro por role + isActive
      const filteredRes = await request(app.getHttpServer())
        .get('/api/users')
        .query({ role: Role.MSP_TECHNICIAN, isActive: 'false' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(filteredRes.body.items).toHaveLength(1);
      expect(filteredRes.body.items[0].id).toBe(special1.id);

      // Paginación
      const pageRes = await request(app.getHttpServer())
        .get('/api/users')
        .query({ page: 2, limit: 2 })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(pageRes.body.meta).toEqual({
        page: 2,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
      expect(pageRes.body.items).toHaveLength(1);
    });

    it('MSP_ADMIN puede listar miembros de una CLIENT SUSPENDED de su MSP', async () => {
      const msp = await createDbOrganization({
        name: 'MSP',
        slug: 'msp',
        type: OrganizationType.MSP,
      });
      const suspendedClient = await createDbOrganization({
        name: 'Client Suspended',
        slug: 'client-suspended',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });
      const mspAdmin = await createDbUser({
        email: 'admin@msp.com',
        fullName: 'MSP Admin',
      });
      const clientUser = await createDbUser({
        email: 'user@client.com',
        fullName: 'Client User',
      });

      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      await createDbMembership({
        userId: clientUser.id,
        organizationId: suspendedClient.id,
        role: Role.CLIENT_USER,
      });

      const token = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      const res = await request(app.getHttpServer())
        .get('/api/users')
        .query({ organizationId: suspendedClient.id })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].id).toBe(clientUser.id);
    });

    it('CLIENT_ADMIN solo ve CLIENT_USER de su CLIENT y recibe 403 si filtra por otro rol o 404 si consulta otra org', async () => {
      const msp = await createDbOrganization({
        name: 'MSP',
        slug: 'msp',
        type: OrganizationType.MSP,
      });
      const client1 = await createDbOrganization({
        name: 'Client 1',
        slug: 'client-1',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });
      const client2 = await createDbOrganization({
        name: 'Client 2',
        slug: 'client-2',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });

      const clientAdmin = await createDbUser({
        email: 'admin@c1.com',
        fullName: 'Client Admin',
      });
      const clientUser = await createDbUser({
        email: 'user@c1.com',
        fullName: 'Client User',
      });

      await createDbMembership({
        userId: clientAdmin.id,
        organizationId: client1.id,
        role: Role.CLIENT_ADMIN,
      });
      await createDbMembership({
        userId: clientUser.id,
        organizationId: client1.id,
        role: Role.CLIENT_USER,
      });

      const token = signAccessToken({
        user: clientAdmin,
        org: client1,
        role: Role.CLIENT_ADMIN,
      });

      // Solo ve CLIENT_USER (excluye al propio CLIENT_ADMIN)
      const listRes = await request(app.getHttpServer())
        .get('/api/users')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(listRes.body.items).toHaveLength(1);
      expect(listRes.body.items[0].id).toBe(clientUser.id);

      // Filtrar por CLIENT_ADMIN -> 403
      await request(app.getHttpServer())
        .get('/api/users')
        .query({ role: Role.CLIENT_ADMIN })
        .set('Authorization', `Bearer ${token}`)
        .expect(403);

      // Consultar otra organización -> 404 + auditoría cross-tenant
      await request(app.getHttpServer())
        .get('/api/users')
        .query({ organizationId: client2.id })
        .set('Authorization', `Bearer ${token}`)
        .expect(404);

      const audits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'auth.cross_tenant_denied' },
      });
      expect(audits).toHaveLength(1);
      expect(audits[0].entityType).toBe('Organization');
      expect(audits[0].entityId).toBe(client2.id);
    });

    it('PLATFORM_ADMIN, MSP_TECHNICIAN y CLIENT_USER reciben 403 en GET /api/users', async () => {
      const msp = await createDbOrganization({
        name: 'MSP',
        slug: 'msp',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client',
        slug: 'client',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });

      const platformAdmin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const mspTech = await createDbUser();
      const clientUser = await createDbUser();

      await createDbMembership({
        userId: mspTech.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
      });
      await createDbMembership({
        userId: clientUser.id,
        organizationId: client.id,
        role: Role.CLIENT_USER,
      });

      await request(app.getHttpServer())
        .get('/api/users')
        .query({ organizationId: msp.id })
        .set(
          'Authorization',
          `Bearer ${signAccessToken({ user: platformAdmin })}`,
        )
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/users')
        .set(
          'Authorization',
          `Bearer ${signAccessToken({
            user: mspTech,
            org: msp,
            role: Role.MSP_TECHNICIAN,
          })}`,
        )
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/users')
        .set(
          'Authorization',
          `Bearer ${signAccessToken({
            user: clientUser,
            org: client,
            role: Role.CLIENT_USER,
          })}`,
        )
        .expect(403);
    });
  });

  describe('GET /api/users/:id', () => {
    it('MSP_ADMIN obtiene el detalle de un miembro en su MSP o en una CLIENT SUSPENDED', async () => {
      const msp = await createDbOrganization({
        name: 'MSP',
        slug: 'msp',
        type: OrganizationType.MSP,
      });
      const suspendedClient = await createDbOrganization({
        name: 'Client Susp',
        slug: 'client-susp',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });

      const mspAdmin = await createDbUser({
        email: 'admin@msp.com',
        fullName: 'MSP Admin',
      });
      const clientUser = await createDbUser({
        email: 'member@client.com',
        fullName: 'Client Member',
      });

      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      await createDbMembership({
        userId: clientUser.id,
        organizationId: suspendedClient.id,
        role: Role.CLIENT_ADMIN,
      });

      const token = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      const res = await request(app.getHttpServer())
        .get(`/api/users/${clientUser.id}`)
        .query({ organizationId: suspendedClient.id })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toMatchObject({
        id: clientUser.id,
        email: 'member@client.com',
        fullName: 'Client Member',
        userIsActive: true,
        membership: {
          organizationId: suspendedClient.id,
          role: Role.CLIENT_ADMIN,
          isActive: true,
        },
      });
    });

    it('CLIENT_ADMIN recibe 403 al consultar a un CLIENT_ADMIN de su CLIENT y 200 con CLIENT_USER', async () => {
      const msp = await createDbOrganization({
        name: 'MSP',
        slug: 'msp',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client',
        slug: 'client',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });

      const clientAdmin = await createDbUser({ fullName: 'Admin 1' });
      const otherClientAdmin = await createDbUser({ fullName: 'Admin 2' });
      const clientUser = await createDbUser({ fullName: 'User 1' });

      await createDbMembership({
        userId: clientAdmin.id,
        organizationId: client.id,
        role: Role.CLIENT_ADMIN,
      });
      await createDbMembership({
        userId: otherClientAdmin.id,
        organizationId: client.id,
        role: Role.CLIENT_ADMIN,
      });
      await createDbMembership({
        userId: clientUser.id,
        organizationId: client.id,
        role: Role.CLIENT_USER,
      });

      const token = signAccessToken({
        user: clientAdmin,
        org: client,
        role: Role.CLIENT_ADMIN,
      });

      await request(app.getHttpServer())
        .get(`/api/users/${otherClientAdmin.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(403);

      const okRes = await request(app.getHttpServer())
        .get(`/api/users/${clientUser.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(okRes.body.id).toBe(clientUser.id);
    });

    it('retorna 404 y audita auth.cross_tenant_denied si el usuario existe activo fuera de la organización objetivo; sin auditoría si fue eliminado o no existe', async () => {
      const msp1 = await createDbOrganization({
        name: 'MSP 1',
        slug: 'msp-1',
        type: OrganizationType.MSP,
      });
      const msp2 = await createDbOrganization({
        name: 'MSP 2',
        slug: 'msp-2',
        type: OrganizationType.MSP,
      });

      const msp1Admin = await createDbUser();
      const msp2User = await createDbUser();
      const deletedUser = await createDbUser({ deletedAt: new Date() });

      await createDbMembership({
        userId: msp1Admin.id,
        organizationId: msp1.id,
        role: Role.MSP_ADMIN,
      });
      await createDbMembership({
        userId: msp2User.id,
        organizationId: msp2.id,
        role: Role.MSP_ADMIN,
      });
      await createDbMembership({
        userId: deletedUser.id,
        organizationId: msp1.id,
        role: Role.MSP_TECHNICIAN,
      });

      const token = signAccessToken({
        user: msp1Admin,
        org: msp1,
        role: Role.MSP_ADMIN,
      });

      // Usuario activo en otra MSP -> 404 + audit
      await request(app.getHttpServer())
        .get(`/api/users/${msp2User.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(404);

      const auditsAfterCross = await dataSource.getRepository(AuditLog).find({
        where: { action: 'auth.cross_tenant_denied' },
      });
      expect(auditsAfterCross).toHaveLength(1);
      expect(auditsAfterCross[0].entityType).toBe('User');
      expect(auditsAfterCross[0].entityId).toBe(msp2User.id);

      // Usuario eliminado -> 404 sin auditoría adicional
      await request(app.getHttpServer())
        .get(`/api/users/${deletedUser.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(404);

      // UUID inexistente -> 404 sin auditoría adicional
      await request(app.getHttpServer())
        .get(`/api/users/${randomUUID()}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(404);

      const auditsFinal = await dataSource.getRepository(AuditLog).find({
        where: { action: 'auth.cross_tenant_denied' },
      });
      expect(auditsFinal).toHaveLength(1);
    });
  });
});
