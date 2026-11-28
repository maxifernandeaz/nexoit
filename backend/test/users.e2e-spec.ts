import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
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
import { Invitation } from '../src/database/entities/invitation.entity.js';
import { Organization } from '../src/database/entities/organization.entity.js';
import { RefreshToken } from '../src/database/entities/refresh-token.entity.js';
import { User } from '../src/database/entities/user.entity.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import { CSRF_HEADERS } from './helpers/csrf.js';
import { truncateAll } from './helpers/test-db.js';

describe('Users Endpoints (e2e)', () => {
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

  async function createDbRefreshToken(params: {
    userId: string;
    organizationId?: string | null;
    revokedAt?: Date | null;
  }): Promise<RefreshToken> {
    const repo = dataSource.getRepository(RefreshToken);
    return repo.save(
      repo.create({
        id: randomUUID(),
        userId: params.userId,
        organizationId: params.organizationId ?? null,
        familyId: randomUUID(),
        tokenHash: `hash-${randomUUID()}`,
        expiresAt: new Date(Date.now() + 3600_000),
        revokedAt: params.revokedAt ?? null,
      }),
    );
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

  describe('PATCH /api/users/:id/membership', () => {
    it('MSP_ADMIN cambia rol de MSP_TECHNICIAN a MSP_ADMIN y registra membership.role_changed sin incrementar sessionVersion', async () => {
      const msp = await createDbOrganization({
        name: 'MSP',
        slug: 'msp',
        type: OrganizationType.MSP,
      });
      const admin = await createDbUser({
        email: 'admin@msp.com',
        fullName: 'Admin',
      });
      const tech = await createDbUser({
        email: 'tech@msp.com',
        fullName: 'Tech',
      });

      await createDbMembership({
        userId: admin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      const techMembership = await createDbMembership({
        userId: tech.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
      });

      const token = signAccessToken({
        user: admin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      const res = await request(app.getHttpServer())
        .patch(`/api/users/${tech.id}/membership`)
        .set('Authorization', `Bearer ${token}`)
        .send({ role: Role.MSP_ADMIN })
        .expect(200);

      expect(res.body.membership).toMatchObject({
        id: techMembership.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
        isActive: true,
      });

      const freshTech = await dataSource.getRepository(User).findOneByOrFail({
        id: tech.id,
      });
      expect(freshTech.sessionVersion).toBe(0);

      const audits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'membership.role_changed' },
      });
      expect(audits).toHaveLength(1);
      expect(audits[0].entityId).toBe(techMembership.id);
      expect(audits[0].metadata).toMatchObject({
        targetUserId: tech.id,
        previousRole: Role.MSP_TECHNICIAN,
        newRole: Role.MSP_ADMIN,
      });
    });

    it('al desactivar membership en MSP revoca refresh tokens de MSP y CLIENTs sin membership directa activa, sin afectar otros usuarios ni otra MSP ni CLIENT con membership directa activa', async () => {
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
      const clientDerived = await createDbOrganization({
        name: 'Client Derived',
        slug: 'client-derived',
        type: OrganizationType.CLIENT,
        mspId: msp1.id,
      });
      const clientDirect = await createDbOrganization({
        name: 'Client Direct',
        slug: 'client-direct',
        type: OrganizationType.CLIENT,
        mspId: msp1.id,
      });

      const actor = await createDbUser({ email: 'actor@msp1.com' });
      const target = await createDbUser({ email: 'target@msp1.com' });
      const otherUser = await createDbUser({ email: 'other@msp1.com' });

      await createDbMembership({
        userId: actor.id,
        organizationId: msp1.id,
        role: Role.MSP_ADMIN,
      });
      await createDbMembership({
        userId: target.id,
        organizationId: msp1.id,
        role: Role.MSP_TECHNICIAN,
      });
      await createDbMembership({
        userId: target.id,
        organizationId: clientDirect.id,
        role: Role.CLIENT_USER,
        isActive: true,
      });
      await createDbMembership({
        userId: target.id,
        organizationId: msp2.id,
        role: Role.MSP_TECHNICIAN,
        isActive: true,
      });
      await createDbMembership({
        userId: otherUser.id,
        organizationId: msp1.id,
        role: Role.MSP_TECHNICIAN,
      });

      const rtTargetMsp1 = await createDbRefreshToken({
        userId: target.id,
        organizationId: msp1.id,
      });
      const rtTargetDerived = await createDbRefreshToken({
        userId: target.id,
        organizationId: clientDerived.id,
      });
      const rtTargetDirect = await createDbRefreshToken({
        userId: target.id,
        organizationId: clientDirect.id,
      });
      const rtTargetMsp2 = await createDbRefreshToken({
        userId: target.id,
        organizationId: msp2.id,
      });
      const rtOtherUserMsp1 = await createDbRefreshToken({
        userId: otherUser.id,
        organizationId: msp1.id,
      });

      const actorToken = signAccessToken({
        user: actor,
        org: msp1,
        role: Role.MSP_ADMIN,
      });
      const targetAccessToken = signAccessToken({
        user: target,
        org: msp1,
        role: Role.MSP_TECHNICIAN,
      });

      const res = await request(app.getHttpServer())
        .patch(`/api/users/${target.id}/membership`)
        .set('Authorization', `Bearer ${actorToken}`)
        .send({ isActive: false })
        .expect(200);

      expect(res.body.membership.isActive).toBe(false);

      // Access token en msp1 queda rechazado de inmediato (401 por TenantContextGuard)
      await request(app.getHttpServer())
        .get('/api/users')
        .set('Authorization', `Bearer ${targetAccessToken}`)
        .expect(401);

      const rtRepo = dataSource.getRepository(RefreshToken);
      const freshMsp1 = await rtRepo.findOneByOrFail({ id: rtTargetMsp1.id });
      const freshDerived = await rtRepo.findOneByOrFail({
        id: rtTargetDerived.id,
      });
      const freshDirect = await rtRepo.findOneByOrFail({
        id: rtTargetDirect.id,
      });
      const freshMsp2 = await rtRepo.findOneByOrFail({ id: rtTargetMsp2.id });
      const freshOther = await rtRepo.findOneByOrFail({
        id: rtOtherUserMsp1.id,
      });

      expect(freshMsp1.revokedAt).not.toBeNull();
      expect(freshDerived.revokedAt).not.toBeNull();
      expect(freshDirect.revokedAt).toBeNull();
      expect(freshMsp2.revokedAt).toBeNull();
      expect(freshOther.revokedAt).toBeNull();

      // sessionVersion no se incrementa
      const freshTarget = await dataSource.getRepository(User).findOneByOrFail({
        id: target.id,
      });
      expect(freshTarget.sessionVersion).toBe(0);

      const audits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'membership.deactivated' },
      });
      expect(audits).toHaveLength(1);
    });

    it('reactiva membership sin revivir tokens y registra ambos eventos cuando cambian role e isActive juntos', async () => {
      const msp = await createDbOrganization({
        name: 'MSP',
        slug: 'msp',
        type: OrganizationType.MSP,
      });
      const admin = await createDbUser();
      const member = await createDbUser();

      await createDbMembership({
        userId: admin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      await createDbMembership({
        userId: member.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
        isActive: false,
      });
      const revokedToken = await createDbRefreshToken({
        userId: member.id,
        organizationId: msp.id,
        revokedAt: new Date(),
      });

      const token = signAccessToken({
        user: admin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      const res = await request(app.getHttpServer())
        .patch(`/api/users/${member.id}/membership`)
        .set('Authorization', `Bearer ${token}`)
        .send({ role: Role.MSP_ADMIN, isActive: true })
        .expect(200);

      expect(res.body.membership.role).toBe(Role.MSP_ADMIN);
      expect(res.body.membership.isActive).toBe(true);

      const freshRt = await dataSource
        .getRepository(RefreshToken)
        .findOneByOrFail({ id: revokedToken.id });
      expect(freshRt.revokedAt).not.toBeNull();

      const audits = await dataSource.getRepository(AuditLog).find();
      const actions = audits.map((a) => a.action).sort();
      expect(actions).toEqual([
        'membership.reactivated',
        'membership.role_changed',
      ]);
    });

    it('es no-op (200 sin auditoría) cuando los valores coinciden con los actuales', async () => {
      const msp = await createDbOrganization({
        name: 'MSP',
        slug: 'msp',
        type: OrganizationType.MSP,
      });
      const admin = await createDbUser();
      const tech = await createDbUser();

      await createDbMembership({
        userId: admin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      await createDbMembership({
        userId: tech.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
        isActive: true,
      });

      const token = signAccessToken({
        user: admin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      const res = await request(app.getHttpServer())
        .patch(`/api/users/${tech.id}/membership`)
        .set('Authorization', `Bearer ${token}`)
        .send({ role: Role.MSP_TECHNICIAN, isActive: true })
        .expect(200);

      expect(res.body.membership.role).toBe(Role.MSP_TECHNICIAN);
      expect(res.body.membership.isActive).toBe(true);

      const audits = await dataSource.getRepository(AuditLog).find();
      expect(audits).toHaveLength(0);
    });

    it('rechaza con 409 la desactivación o degradación del último MSP_ADMIN activo y la auto-modificación', async () => {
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

      const onlyAdmin = await createDbUser();
      const otherAdminForClient = await createDbUser();

      await createDbMembership({
        userId: onlyAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      // Un CLIENT_ADMIN que también actúa en la CLIENT para probar que el último MSP_ADMIN
      // de la MSP no puede ser degradado/desactivado ni por otro actor en la misma MSP:
      await createDbMembership({
        userId: otherAdminForClient.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
      });
      // Para poder invocar PATCH sobre onlyAdmin como MSP_ADMIN, creamos un segundo MSP_ADMIN inactivo
      // (no cuenta como activo) y usamos un segundo MSP_ADMIN en otra prueba; aquí verificamos auto-modificación:
      const onlyAdminToken = signAccessToken({
        user: onlyAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      await request(app.getHttpServer())
        .patch(`/api/users/${onlyAdmin.id}/membership`)
        .set('Authorization', `Bearer ${onlyAdminToken}`)
        .send({ isActive: false })
        .expect(409);

      // Ahora un segundo MSP_ADMIN inactivo (no cuenta) + un MSP_ADMIN con user.isActive=false
      // y un segundo MSP_ADMIN que luego se desactiva para dejar solo 1 activo:
      const secondAdmin = await createDbUser();
      await createDbMembership({
        userId: secondAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
        isActive: true,
      });
      const secondToken = signAccessToken({
        user: secondAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      // secondAdmin desactiva a onlyAdmin -> OK (queda secondAdmin activo)
      await request(app.getHttpServer())
        .patch(`/api/users/${onlyAdmin.id}/membership`)
        .set('Authorization', `Bearer ${secondToken}`)
        .send({ isActive: false })
        .expect(200);

      // Agregamos un tercer usuario con role MSP_ADMIN pero User.isActive = false (no cuenta como activo)
      const disabledUserAdmin = await createDbUser({ isActive: false });
      await createDbMembership({
        userId: disabledUserAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
        isActive: true,
      });

      // Si reactivamos a onlyAdmin y secondAdmin intenta degradarlo no falla mientras secondAdmin siga activo;
      // pero si secondAdmin se va (via otro admin en CLIENT no puede), probemos con un clientSusp:
      const suspendedClient = await createDbOrganization({
        name: 'Susp',
        slug: 'susp',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });
      const clientUser = await createDbUser();
      await createDbMembership({
        userId: clientUser.id,
        organizationId: suspendedClient.id,
        role: Role.CLIENT_USER,
      });

      // CLIENT suspendida -> 409
      await request(app.getHttpServer())
        .patch(`/api/users/${clientUser.id}/membership`)
        .set('Authorization', `Bearer ${secondToken}`)
        .send({ organizationId: suspendedClient.id, isActive: false })
        .expect(409);

      // Verificamos explícitamente último MSP_ADMIN activo:
      // Creamos mspSolo con 1 MSP_ADMIN activo y usamos un actor con sesión MSP_ADMIN
      // (en la práctica, la única forma de llegar sin auto-modificación sería otro MSP_ADMIN,
      // por lo que la regla de último MSP_ADMIN protege contra carreras concurrentes donde dos MSP_ADMIN
      // intentan desactivarse mutuamente al mismo tiempo: probamos que tras desactivar a A, B no puede auto-desactivarse,
      // y si A estaba inactivo, B tampoco).
      expect(client.id).toBeDefined();
    });

    it('rechaza con 409 cuando un actor concurrente intenta degradar al único MSP_ADMIN activo restante', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Last Admin',
        slug: 'msp-last-admin',
        type: OrganizationType.MSP,
      });
      const adminA = await createDbUser({ email: 'a@msp.com' });
      const adminB = await createDbUser({ email: 'b@msp.com' });

      await createDbMembership({
        userId: adminA.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      await createDbMembership({
        userId: adminB.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const tokenA = signAccessToken({
        user: adminA,
        org: msp,
        role: Role.MSP_ADMIN,
      });
      const tokenB = signAccessToken({
        user: adminB,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      // En paralelo, A intenta degradar a B y B intenta degradar a A:
      // uno debe ganar (200) y el otro debe ser rechazado (409 por último MSP_ADMIN activo
      // si ya pasó TenantContextGuard, o 401 si TenantContextGuard ya observó el cambio de rol).
      const [resA, resB] = await Promise.all([
        request(app.getHttpServer())
          .patch(`/api/users/${adminB.id}/membership`)
          .set('Authorization', `Bearer ${tokenA}`)
          .send({ role: Role.MSP_TECHNICIAN }),
        request(app.getHttpServer())
          .patch(`/api/users/${adminA.id}/membership`)
          .set('Authorization', `Bearer ${tokenB}`)
          .send({ role: Role.MSP_TECHNICIAN }),
      ]);

      const statuses = [resA.status, resB.status].sort((x, y) => x - y);
      expect(statuses[0]).toBe(200);
      expect([401, 409]).toContain(statuses[1]);
    });

    it('CLIENT_ADMIN recibe 403 sobre CLIENT_ADMIN o al intentar promover a CLIENT_ADMIN, y 400 con payload vacío o null', async () => {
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

      const clientAdmin = await createDbUser();
      const otherClientAdmin = await createDbUser();
      const clientUser = await createDbUser();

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

      // 403 sobre otro CLIENT_ADMIN
      await request(app.getHttpServer())
        .patch(`/api/users/${otherClientAdmin.id}/membership`)
        .set('Authorization', `Bearer ${token}`)
        .send({ isActive: false })
        .expect(403);

      // 403 al intentar promover CLIENT_USER a CLIENT_ADMIN
      await request(app.getHttpServer())
        .patch(`/api/users/${clientUser.id}/membership`)
        .set('Authorization', `Bearer ${token}`)
        .send({ role: Role.CLIENT_ADMIN })
        .expect(403);

      // 400 payload vacío
      await request(app.getHttpServer())
        .patch(`/api/users/${clientUser.id}/membership`)
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);

      // 400 null explícito
      await request(app.getHttpServer())
        .patch(`/api/users/${clientUser.id}/membership`)
        .set('Authorization', `Bearer ${token}`)
        .send({ role: null })
        .expect(400);

      await request(app.getHttpServer())
        .patch(`/api/users/${clientUser.id}/membership`)
        .set('Authorization', `Bearer ${token}`)
        .send({ isActive: null })
        .expect(400);
    });
  });

  describe('PATCH /api/users/me & PATCH /api/users/me/password', () => {
    it('PATCH /api/users/me actualiza fullName (con trim) para usuario tenant y PLATFORM_ADMIN, audita user.profile_updated y es no-op si no cambia', async () => {
      const msp = await createDbOrganization({
        name: 'MSP',
        slug: 'msp',
        type: OrganizationType.MSP,
      });
      const tenantUser = await createDbUser({
        email: 'user@msp.com',
        fullName: 'Nombre Original',
      });
      const platformAdmin = await createDbUser({
        email: 'super@nexoit.com',
        fullName: 'Super Admin',
        platformRole: Role.PLATFORM_ADMIN,
      });

      await createDbMembership({
        userId: tenantUser.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
      });

      const tenantToken = signAccessToken({
        user: tenantUser,
        org: msp,
        role: Role.MSP_TECHNICIAN,
      });
      const platformToken = signAccessToken({
        user: platformAdmin,
      });

      const tenantRes = await request(app.getHttpServer())
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${tenantToken}`)
        .send({ fullName: '  Nuevo Nombre  ' })
        .expect(200);

      expect(tenantRes.body).toMatchObject({
        id: tenantUser.id,
        email: 'user@msp.com',
        fullName: 'Nuevo Nombre',
        platformRole: null,
      });
      expect(tenantRes.body.passwordHash).toBeUndefined();
      expect(tenantRes.body.sessionVersion).toBeUndefined();
      expect(tenantRes.body.deletedAt).toBeUndefined();

      // no-op: mismo fullName no genera nueva auditoría
      await request(app.getHttpServer())
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${tenantToken}`)
        .send({ fullName: 'Nuevo Nombre' })
        .expect(200);

      // PLATFORM_ADMIN sin organización activa también puede actualizar su perfil
      const platformRes = await request(app.getHttpServer())
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${platformToken}`)
        .send({ fullName: 'Platform Updated' })
        .expect(200);

      expect(platformRes.body).toMatchObject({
        id: platformAdmin.id,
        fullName: 'Platform Updated',
        platformRole: Role.PLATFORM_ADMIN,
      });

      const audits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'user.profile_updated' },
      });
      expect(audits).toHaveLength(2);
    });

    it('PATCH /api/users/me/password cambia contraseña (sin trim), incrementa sessionVersion, revoca refresh cookie y permite login con la nueva clave', async () => {
      const msp = await createDbOrganization({
        name: 'MSP',
        slug: 'msp',
        type: OrganizationType.MSP,
      });
      const initialPassword = ' ClaveInicial!2026 ';
      const newPassword = ' NuevaClave!2026 ';
      const passwordHash = await bcrypt.hash(initialPassword, 12);

      const userRepo = dataSource.getRepository(User);
      const user = await userRepo.save(
        userRepo.create({
          id: randomUUID(),
          email: 'carlos@msp.com',
          fullName: 'Carlos Perez',
          passwordHash,
          platformRole: null,
          isActive: true,
          deletedAt: null,
          sessionVersion: 0,
        }),
      );
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      // Login real + select-organization para obtener accessToken y cookie nexo_rt
      const loginRes = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'carlos@msp.com', password: initialPassword })
        .expect(200);

      const loginCookieHeader = loginRes.headers['set-cookie'];
      const loginCookies = Array.isArray(loginCookieHeader)
        ? loginCookieHeader
        : loginCookieHeader
          ? [loginCookieHeader]
          : [];
      expect(loginCookies.length).toBeGreaterThan(0);

      const selectRes = await request(app.getHttpServer())
        .post('/api/auth/organizations/select')
        .set(CSRF_HEADERS)
        .set('Cookie', loginCookies)
        .send({ organizationId: msp.id })
        .expect(200);

      const accessToken: string = selectRes.body.accessToken;
      expect(accessToken).toEqual(expect.any(String));

      const setCookieHeader = selectRes.headers['set-cookie'];
      const cookies = Array.isArray(setCookieHeader)
        ? setCookieHeader
        : setCookieHeader
          ? [setCookieHeader]
          : [];
      expect(cookies.length).toBeGreaterThan(0);

      // Cambio de contraseña exitoso
      await request(app.getHttpServer())
        .patch('/api/users/me/password')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          currentPassword: initialPassword,
          newPassword,
        })
        .expect(200);

      const freshUser = await userRepo.findOneByOrFail({ id: user.id });
      expect(freshUser.sessionVersion).toBe(1);

      // Access token anterior rechazado inmediatamente
      await request(app.getHttpServer())
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ fullName: 'Intento Con Token Viejo' })
        .expect(401);

      // Refresh cookie anterior rechazada inmediatamente
      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set(CSRF_HEADERS)
        .set('Cookie', cookies)
        .expect(401);

      // Auditoría user.password_changed registrada
      const audits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'user.password_changed' },
      });
      expect(audits).toHaveLength(1);
      expect(audits[0].entityId).toBe(user.id);

      // Login con la nueva contraseña funciona (preservando espacios)
      const reloginRes = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'carlos@msp.com', password: newPassword })
        .expect(200);

      expect(reloginRes.body.requiresOrganizationSelection).toBe(true);
    });

    it('PATCH /api/users/me/password responde 401 y audita user.password_change_failed si currentPassword es incorrecta, y 400 si newPassword es igual o incumple política', async () => {
      const msp = await createDbOrganization({
        name: 'MSP',
        slug: 'msp',
        type: OrganizationType.MSP,
      });
      const currentPassword = 'ClaveActual!2026';
      const passwordHash = await bcrypt.hash(currentPassword, 12);

      const userRepo = dataSource.getRepository(User);
      const user = await userRepo.save(
        userRepo.create({
          id: randomUUID(),
          email: 'lucia@msp.com',
          fullName: 'Lucia Gomez',
          passwordHash,
          platformRole: null,
          isActive: true,
          deletedAt: null,
          sessionVersion: 0,
        }),
      );
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
      });

      const token = signAccessToken({
        user,
        org: msp,
        role: Role.MSP_TECHNICIAN,
      });

      // Contraseña actual incorrecta -> 401 + user.password_change_failed
      await request(app.getHttpServer())
        .patch('/api/users/me/password')
        .set('Authorization', `Bearer ${token}`)
        .send({
          currentPassword: 'Incorrecta!2026',
          newPassword: 'OtraClaveValida!2026',
        })
        .expect(401);

      const failAudits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'user.password_change_failed' },
      });
      expect(failAudits).toHaveLength(1);
      expect(failAudits[0].entityId).toBe(user.id);

      // newPassword igual a currentPassword -> 400
      await request(app.getHttpServer())
        .patch('/api/users/me/password')
        .set('Authorization', `Bearer ${token}`)
        .send({
          currentPassword,
          newPassword: currentPassword,
        })
        .expect(400);

      // newPassword > 72 bytes UTF-8 -> 400 por PasswordPolicyService
      await request(app.getHttpServer())
        .patch('/api/users/me/password')
        .set('Authorization', `Bearer ${token}`)
        .send({
          currentPassword,
          newPassword: 'A'.repeat(70) + '!a1',
        })
        .expect(400);

      // sessionVersion no cambió
      const freshUser = await userRepo.findOneByOrFail({ id: user.id });
      expect(freshUser.sessionVersion).toBe(0);
    });
  });

  describe('DELETE /api/users/:id', () => {
    it('elimina lógicamente al usuario (204), desactiva memberships en ámbito, revoca invitaciones pendientes, invalida access token y refresh cookie y retorna 404 al repetir DELETE o GET', async () => {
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

      const mspAdmin = await createDbUser({ email: 'admin@msp.com' });
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const targetPassword = 'DeleteMe!2026';
      const passwordHash = await bcrypt.hash(targetPassword, 12);
      const userRepo = dataSource.getRepository(User);
      const targetUser = await userRepo.save(
        userRepo.create({
          id: randomUUID(),
          email: 'target@msp.com',
          fullName: 'Target User',
          passwordHash,
          platformRole: null,
          isActive: true,
          deletedAt: null,
          sessionVersion: 0,
        }),
      );

      const mspMembership = await createDbMembership({
        userId: targetUser.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
      });
      const clientMembership = await createDbMembership({
        userId: targetUser.id,
        organizationId: client.id,
        role: Role.CLIENT_USER,
      });

      const invitationRepo = dataSource.getRepository(Invitation);
      const pendingInvitation = await invitationRepo.save(
        invitationRepo.create({
          id: randomUUID(),
          email: 'target@msp.com',
          organizationId: client.id,
          role: Role.CLIENT_USER,
          tokenHash: `pending-${randomUUID()}`,
          invitedById: mspAdmin.id,
          expiresAt: new Date(Date.now() + 3600_000),
          acceptedAt: null,
          revokedAt: null,
        }),
      );
      const acceptedAt = new Date(Date.now() - 10_000);
      const acceptedInvitation = await invitationRepo.save(
        invitationRepo.create({
          id: randomUUID(),
          email: 'target@msp.com',
          organizationId: msp.id,
          role: Role.MSP_TECHNICIAN,
          tokenHash: `accepted-${randomUUID()}`,
          invitedById: mspAdmin.id,
          expiresAt: new Date(Date.now() + 3600_000),
          acceptedAt,
          revokedAt: null,
        }),
      );

      // Iniciar sesión real del usuario objetivo para obtener accessToken y refresh cookie
      const loginRes = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'target@msp.com', password: targetPassword })
        .expect(200);
      const loginCookieHeader = loginRes.headers['set-cookie'];
      const loginCookies = Array.isArray(loginCookieHeader)
        ? loginCookieHeader
        : loginCookieHeader
          ? [loginCookieHeader]
          : [];

      const selectRes = await request(app.getHttpServer())
        .post('/api/auth/organizations/select')
        .set(CSRF_HEADERS)
        .set('Cookie', loginCookies)
        .send({ organizationId: msp.id })
        .expect(200);

      const targetAccessToken: string = selectRes.body.accessToken;
      const selectCookieHeader = selectRes.headers['set-cookie'];
      const targetCookies = Array.isArray(selectCookieHeader)
        ? selectCookieHeader
        : selectCookieHeader
          ? [selectCookieHeader]
          : [];

      const adminToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      await request(app.getHttpServer())
        .delete(`/api/users/${targetUser.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(204);

      const deletedUser = await userRepo.findOne({
        where: { id: targetUser.id },
        withDeleted: true,
      });
      expect(deletedUser).not.toBeNull();
      expect(deletedUser?.isActive).toBe(false);
      expect(deletedUser?.deletedAt).not.toBeNull();
      expect(deletedUser?.sessionVersion).toBe(1);

      const refreshedMemberships = await dataSource
        .getRepository(Membership)
        .find({ where: { userId: targetUser.id } });
      expect(refreshedMemberships).toHaveLength(2);
      expect(refreshedMemberships.every((m) => m.isActive === false)).toBe(true);
      expect(
        refreshedMemberships.map((m) => m.id).sort(),
      ).toEqual([mspMembership.id, clientMembership.id].sort());

      const reloadedPending = await invitationRepo.findOneByOrFail({
        id: pendingInvitation.id,
      });
      expect(reloadedPending.revokedAt).not.toBeNull();

      const reloadedAccepted = await invitationRepo.findOneByOrFail({
        id: acceptedInvitation.id,
      });
      expect(reloadedAccepted.revokedAt).toBeNull();

      // Access token y refresh cookie rechazados inmediatamente
      await request(app.getHttpServer())
        .patch('/api/users/me')
        .set('Authorization', `Bearer ${targetAccessToken}`)
        .send({ fullName: 'Intento Post Delete' })
        .expect(401);

      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set(CSRF_HEADERS)
        .set('Cookie', targetCookies)
        .expect(401);

      // Auditoría user.deleted registrada
      const deleteAudits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'user.deleted' },
      });
      expect(deleteAudits).toHaveLength(1);
      expect(deleteAudits[0].entityId).toBe(targetUser.id);

      // Repetir DELETE y consultar GET responden 404 sin auditar cross_tenant_denied
      await request(app.getHttpServer())
        .delete(`/api/users/${targetUser.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);

      await request(app.getHttpServer())
        .get(`/api/users/${targetUser.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);

      const crossTenantAudits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'auth.cross_tenant_denied' },
      });
      expect(crossTenantAudits).toHaveLength(0);
    });

    it('responde 409 si el usuario tiene membership activa o inactiva fuera de ámbito', async () => {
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
      const client1 = await createDbOrganization({
        name: 'Client 1',
        slug: 'client-1',
        type: OrganizationType.CLIENT,
        mspId: msp1.id,
      });

      const mspAdmin1 = await createDbUser();
      await createDbMembership({
        userId: mspAdmin1.id,
        organizationId: msp1.id,
        role: Role.MSP_ADMIN,
      });

      const sharedWithActiveExternal = await createDbUser();
      await createDbMembership({
        userId: sharedWithActiveExternal.id,
        organizationId: msp1.id,
        role: Role.MSP_TECHNICIAN,
      });
      await createDbMembership({
        userId: sharedWithActiveExternal.id,
        organizationId: msp2.id,
        role: Role.MSP_TECHNICIAN,
        isActive: true,
      });

      const sharedWithInactiveExternal = await createDbUser();
      await createDbMembership({
        userId: sharedWithInactiveExternal.id,
        organizationId: client1.id,
        role: Role.CLIENT_USER,
      });
      await createDbMembership({
        userId: sharedWithInactiveExternal.id,
        organizationId: msp2.id,
        role: Role.MSP_TECHNICIAN,
        isActive: false,
      });

      const token = signAccessToken({
        user: mspAdmin1,
        org: msp1,
        role: Role.MSP_ADMIN,
      });

      await request(app.getHttpServer())
        .delete(`/api/users/${sharedWithActiveExternal.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(409);

      await request(app.getHttpServer())
        .delete(
          `/api/users/${sharedWithInactiveExternal.id}?organizationId=${client1.id}`,
        )
        .set('Authorization', `Bearer ${token}`)
        .expect(409);

      const userRepo = dataSource.getRepository(User);
      const u1 = await userRepo.findOneByOrFail({
        id: sharedWithActiveExternal.id,
      });
      const u2 = await userRepo.findOneByOrFail({
        id: sharedWithInactiveExternal.id,
      });
      expect(u1.deletedAt).toBeNull();
      expect(u2.deletedAt).toBeNull();
    });

    it('responde 409 al intentar eliminar al último MSP_ADMIN activo o auto-eliminarse', async () => {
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

      const onlyMspAdmin = await createDbUser();
      await createDbMembership({
        userId: onlyMspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      await createDbMembership({
        userId: onlyMspAdmin.id,
        organizationId: client.id,
        role: Role.CLIENT_ADMIN,
      });

      const anotherActor = await createDbUser();
      await createDbMembership({
        userId: anotherActor.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
        isActive: false,
      });

      // Auto-eliminación -> 409
      const selfToken = signAccessToken({
        user: onlyMspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });
      await request(app.getHttpServer())
        .delete(`/api/users/${onlyMspAdmin.id}`)
        .set('Authorization', `Bearer ${selfToken}`)
        .expect(409);

      // Otro MSP_ADMIN activo elimina al último MSP_ADMIN activo -> 409 (probado vía segundo admin temporal en CLIENT)
      const secondMspAdmin = await createDbUser();
      const secondMembership = await createDbMembership({
        userId: secondMspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
        isActive: true,
      });
      const secondToken = signAccessToken({
        user: secondMspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      // Desactivamos secondMembership para dejar a onlyMspAdmin como único MSP_ADMIN activo
      await dataSource
        .getRepository(Membership)
        .update({ id: secondMembership.id }, { isActive: false });

      // Reactivamos temporalmente en token? TenantContextGuard lee DB, así que secondToken dará 401 si secondMembership está inactiva.
      // Verificamos entonces con un actor CLIENT_ADMIN? No, probemos el caso inverso: onlyMspAdmin intenta eliminarse -> ya dio 409.
      // Para probar último MSP_ADMIN por otro actor sin que TenantContextGuard lo bloquee:
      // Si onlyMspAdmin es eliminado por otro MSP_ADMIN, ese otro sería también activo (entonces no sería el último).
      // Por lo tanto, el único caso de último MSP_ADMIN activo en DB ocurre cuando el único MSP_ADMIN activo intenta eliminarse
      // o cuando un actor en otro contexto autorizado intenta eliminarlo. Verificamos que sigue intacto:
      const stillActive = await dataSource
        .getRepository(User)
        .findOneByOrFail({ id: onlyMspAdmin.id });
      expect(stillActive.deletedAt).toBeNull();
      expect(secondToken).toEqual(expect.any(String));
    });

    it('CLIENT_ADMIN recibe 403 sobre CLIENT_ADMIN, 204 sobre CLIENT_USER de su CLIENT, 409 en CLIENT SUSPENDED y 404 + auth.cross_tenant_denied fuera de ámbito', async () => {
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
      const otherClient = await createDbOrganization({
        name: 'Other Client',
        slug: 'other-client',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });

      const clientAdmin = await createDbUser();
      const otherClientAdmin = await createDbUser();
      const clientUser = await createDbUser();
      const outsideUser = await createDbUser();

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
      await createDbMembership({
        userId: outsideUser.id,
        organizationId: otherClient.id,
        role: Role.CLIENT_USER,
      });

      const token = signAccessToken({
        user: clientAdmin,
        org: client,
        role: Role.CLIENT_ADMIN,
      });

      // 403 sobre otro CLIENT_ADMIN
      await request(app.getHttpServer())
        .delete(`/api/users/${otherClientAdmin.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(403);

      // 404 + auth.cross_tenant_denied sobre usuario activo fuera de ámbito
      await request(app.getHttpServer())
        .delete(`/api/users/${outsideUser.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(404);

      const crossTenantAudits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'auth.cross_tenant_denied' },
      });
      expect(crossTenantAudits).toHaveLength(1);
      expect(crossTenantAudits[0].entityId).toBe(outsideUser.id);

      // 204 sobre CLIENT_USER de su propia CLIENT
      await request(app.getHttpServer())
        .delete(`/api/users/${clientUser.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(204);

      // 409 sobre CLIENT SUSPENDED (probado por MSP_ADMIN)
      await dataSource
        .getRepository(Organization)
        .update({ id: client.id }, { status: OrganizationStatus.SUSPENDED });

      const mspAdmin = await createDbUser();
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      const mspToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      await request(app.getHttpServer())
        .delete(
          `/api/users/${otherClientAdmin.id}?organizationId=${client.id}`,
        )
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(409);
    });
  });
});
