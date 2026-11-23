import { createHash, randomBytes, randomUUID } from 'node:crypto';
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
import { truncateAll } from './helpers/test-db.js';

describe('Auth Session Endpoints (e2e)', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    dataSource = app.get(DataSource);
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

  async function createDbOrganization(
    params: {
      name?: string;
      slug?: string;
      type?: OrganizationType;
      status?: OrganizationStatus;
      mspId?: string | null;
      deletedAt?: Date | null;
    } = {},
  ): Promise<Organization> {
    const repo = dataSource.getRepository(Organization);
    const id = randomUUID();
    return await repo.save(
      repo.create({
        id,
        name: params.name ?? `Org ${id.slice(0, 8)}`,
        slug: params.slug ?? `slug-${id.slice(0, 8)}`,
        type: params.type ?? OrganizationType.MSP,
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

  async function createDbRefreshToken(params: {
    userId: string;
    familyId?: string;
    organizationId?: string | null;
    expiresAt?: Date;
    revokedAt?: Date | null;
  }): Promise<{ rawToken: string; refreshToken: RefreshToken }> {
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const repo = dataSource.getRepository(RefreshToken);
    const refreshToken = await repo.save(
      repo.create({
        id: randomUUID(),
        userId: params.userId,
        familyId: params.familyId ?? randomUUID(),
        tokenHash,
        organizationId: params.organizationId ?? null,
        expiresAt:
          params.expiresAt ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        revokedAt: params.revokedAt ?? null,
      }),
    );
    return { rawToken, refreshToken };
  }

  function expectClearedCookie(res: request.Response) {
    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();
    const cookieHeader = Array.isArray(cookies)
      ? cookies.join('; ')
      : String(cookies);
    expect(cookieHeader).toContain('nexo_rt=;');
    expect(cookieHeader.toLowerCase()).toContain('path=/api/auth');
    expect(cookieHeader.toLowerCase()).toContain('httponly');
  }

  describe('GET /api/auth/me', () => {
    it('1) Estado PLATFORM_ADMIN: responde 200 con accessToken: null, activeOrganization: null, organizations: [] y requiresOrganizationSelection: false', async () => {
      const user = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
        fullName: 'Super Admin',
      });
      const { rawToken, refreshToken: initialToken } =
        await createDbRefreshToken({
          userId: user.id,
          organizationId: null,
        });

      const res = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', [`nexo_rt=${rawToken}`]);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        accessToken: null,
        expiresIn: null,
        tokenType: null,
        requiresOrganizationSelection: false,
        user: {
          id: user.id,
          email: user.email,
          fullName: 'Super Admin',
          platformRole: Role.PLATFORM_ADMIN,
        },
        activeOrganization: null,
        organizations: [],
      });

      // No debe emitir Set-Cookie de rotación
      expect(res.headers['set-cookie']).toBeUndefined();

      // No debe rotar ni revocar el token en base de datos
      const tokenInDb = await dataSource
        .getRepository(RefreshToken)
        .createQueryBuilder('token')
        .addSelect('token.tokenHash')
        .where('token.id = :id', { id: initialToken.id })
        .getOne();
      expect(tokenInDb).toBeDefined();
      expect(tokenInDb!.tokenHash).toBe(initialToken.tokenHash);
      expect(tokenInDb!.revokedAt).toBeNull();
    });

    it('2) Estado pendiente: responde 200 con accessToken: null, activeOrganization: null, requiresOrganizationSelection: true y organizaciones vivas', async () => {
      const user = await createDbUser({ fullName: 'Pending User' });
      const msp = await createDbOrganization({
        name: 'Alpha MSP',
        type: OrganizationType.MSP,
      });
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const { rawToken, refreshToken: initialToken } =
        await createDbRefreshToken({
          userId: user.id,
          organizationId: null,
        });

      const res = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', [`nexo_rt=${rawToken}`]);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        accessToken: null,
        expiresIn: null,
        tokenType: null,
        requiresOrganizationSelection: true,
        user: {
          id: user.id,
          email: user.email,
          fullName: 'Pending User',
          platformRole: null,
        },
        activeOrganization: null,
        organizations: [
          {
            id: msp.id,
            name: msp.name,
            slug: msp.slug,
            type: OrganizationType.MSP,
            mspId: msp.id,
            role: Role.MSP_ADMIN,
          },
        ],
      });

      expect(res.headers['set-cookie']).toBeUndefined();

      const tokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: initialToken.id });
      expect(tokenInDb!.revokedAt).toBeNull();
    });

    it('3) Estado activo: responde 200 con activeOrganization poblada, requiresOrganizationSelection: false y accessToken: null', async () => {
      const user = await createDbUser({ fullName: 'Active User' });
      const msp = await createDbOrganization({
        name: 'Beta MSP',
        type: OrganizationType.MSP,
      });
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const { rawToken, refreshToken: initialToken } =
        await createDbRefreshToken({
          userId: user.id,
          organizationId: msp.id,
        });

      const res = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', [`nexo_rt=${rawToken}`]);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        accessToken: null,
        expiresIn: null,
        tokenType: null,
        requiresOrganizationSelection: false,
        user: {
          id: user.id,
          email: user.email,
          fullName: 'Active User',
          platformRole: null,
        },
        activeOrganization: {
          id: msp.id,
          name: msp.name,
          slug: msp.slug,
          type: OrganizationType.MSP,
          mspId: msp.id,
          role: Role.MSP_ADMIN,
        },
        organizations: [
          {
            id: msp.id,
            name: msp.name,
            slug: msp.slug,
            type: OrganizationType.MSP,
            mspId: msp.id,
            role: Role.MSP_ADMIN,
          },
        ],
      });

      expect(res.headers['set-cookie']).toBeUndefined();

      const tokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: initialToken.id });
      expect(tokenInDb!.revokedAt).toBeNull();
    });

    it('Aplica precedencia de membresía MSP en organizaciones CLIENT y excluye organizaciones suspendidas/eliminadas', async () => {
      const user = await createDbUser();
      const msp = await createDbOrganization({
        name: 'Omega MSP',
        type: OrganizationType.MSP,
      });
      const clientActive = await createDbOrganization({
        name: 'Client Alpha',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });
      await createDbOrganization({
        name: 'Client Suspended',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });
      await createDbOrganization({
        name: 'Client Deleted',
        type: OrganizationType.CLIENT,
        deletedAt: new Date(),
        mspId: msp.id,
      });

      // Membresía MSP_ADMIN en la MSP
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      // Membresía directa con CLIENT_USER en clientActive -> prevalece MSP_ADMIN
      await createDbMembership({
        userId: user.id,
        organizationId: clientActive.id,
        role: Role.CLIENT_USER,
      });

      const { rawToken } = await createDbRefreshToken({
        userId: user.id,
        organizationId: null,
      });

      const res = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', [`nexo_rt=${rawToken}`]);

      expect(res.status).toBe(200);
      const orgNames = res.body.organizations.map(
        (o: { name: string }) => o.name,
      );
      expect(orgNames).toContain('Omega MSP');
      expect(orgNames).toContain('Client Alpha');
      expect(orgNames).not.toContain('Client Suspended');
      expect(orgNames).not.toContain('Client Deleted');

      const clientAlpha = res.body.organizations.find(
        (o: { id: string }) => o.id === clientActive.id,
      );
      expect(clientAlpha.role).toBe(Role.MSP_ADMIN); // Prevalece el rol MSP
    });

    it('Rechaza con 401 y limpia cookie si la organización activa fue suspendida', async () => {
      const user = await createDbUser();
      const msp = await createDbOrganization({
        name: 'Target MSP',
        type: OrganizationType.MSP,
      });
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      const { rawToken } = await createDbRefreshToken({
        userId: user.id,
        organizationId: msp.id,
      });

      // Suspender la organización activa
      await dataSource
        .getRepository(Organization)
        .update({ id: msp.id }, { status: OrganizationStatus.SUSPENDED });

      const res = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', [`nexo_rt=${rawToken}`]);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(res);
    });

    it('Rechaza con 401 y limpia cookie si la membresía de la organización activa fue revocada/inactivada', async () => {
      const user = await createDbUser();
      const msp = await createDbOrganization({
        name: 'Target MSP',
        type: OrganizationType.MSP,
      });
      const membership = await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      const { rawToken } = await createDbRefreshToken({
        userId: user.id,
        organizationId: msp.id,
      });

      // Inactivar la membresía
      await dataSource
        .getRepository(Membership)
        .update({ id: membership.id }, { isActive: false });

      const res = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', [`nexo_rt=${rawToken}`]);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(res);
    });

    it('Rechaza con 401 y limpia cookie si el usuario fue desactivado o eliminado', async () => {
      const user = await createDbUser({ isActive: false });
      const { rawToken } = await createDbRefreshToken({
        userId: user.id,
        organizationId: null,
      });

      const res = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', [`nexo_rt=${rawToken}`]);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(res);
    });

    it('Rechaza con 401 y limpia cookie ante falta de cookie nexo_rt', async () => {
      const res = await request(app.getHttpServer()).get('/api/auth/me');

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(res);
    });

    it('Rechaza con 401 ante presencia única de Authorization Bearer sin cookie', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', 'Bearer some.invalid.or.valid.jwt');

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(res);
    });

    it('Rechaza con 401 si la cookie nexo_rt contiene un token revocado o expirado', async () => {
      const user = await createDbUser();
      const { rawToken: revokedToken } = await createDbRefreshToken({
        userId: user.id,
        revokedAt: new Date(),
      });

      const res1 = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', [`nexo_rt=${revokedToken}`]);

      expect(res1.status).toBe(401);
      expectClearedCookie(res1);

      const { rawToken: expiredToken } = await createDbRefreshToken({
        userId: user.id,
        expiresAt: new Date(Date.now() - 5000),
      });

      const res2 = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', [`nexo_rt=${expiredToken}`]);

      expect(res2.status).toBe(401);
      expectClearedCookie(res2);
    });
  });

  describe('GET /api/auth/organizations', () => {
    it('1) Estado PLATFORM_ADMIN: responde 200 con { organizations: [] }', async () => {
      const user = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const { rawToken, refreshToken: initialToken } =
        await createDbRefreshToken({
          userId: user.id,
          organizationId: null,
        });

      const res = await request(app.getHttpServer())
        .get('/api/auth/organizations')
        .set('Cookie', [`nexo_rt=${rawToken}`]);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ organizations: [] });
      expect(res.headers['set-cookie']).toBeUndefined();

      const tokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: initialToken.id });
      expect(tokenInDb!.revokedAt).toBeNull();
    });

    it('2) Usuario normal: responde 200 con lista viva de organizaciones aplicando precedencia de membresía', async () => {
      const user = await createDbUser();
      const msp = await createDbOrganization({
        name: 'MSP Central',
        type: OrganizationType.MSP,
      });
      await createDbOrganization({
        name: 'Client Alpha',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const { rawToken, refreshToken: initialToken } =
        await createDbRefreshToken({
          userId: user.id,
          organizationId: null,
        });

      const res = await request(app.getHttpServer())
        .get('/api/auth/organizations')
        .set('Cookie', [`nexo_rt=${rawToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.organizations).toHaveLength(2);
      expect(res.body.organizations[0].name).toBe('Client Alpha');
      expect(res.body.organizations[0].role).toBe(Role.MSP_ADMIN);
      expect(res.body.organizations[1].name).toBe('MSP Central');
      expect(res.body.organizations[1].role).toBe(Role.MSP_ADMIN);
      expect(res.headers['set-cookie']).toBeUndefined();

      const tokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: initialToken.id });
      expect(tokenInDb!.revokedAt).toBeNull();
    });

    it('3) Usuario normal con organización activa: si la organización activa fue suspendida, responde 401 y limpia cookie', async () => {
      const user = await createDbUser();
      const msp = await createDbOrganization({
        name: 'Target MSP',
        type: OrganizationType.MSP,
      });
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      const { rawToken } = await createDbRefreshToken({
        userId: user.id,
        organizationId: msp.id,
      });

      // Suspender la organización activa
      await dataSource
        .getRepository(Organization)
        .update({ id: msp.id }, { status: OrganizationStatus.SUSPENDED });

      const res = await request(app.getHttpServer())
        .get('/api/auth/organizations')
        .set('Cookie', [`nexo_rt=${rawToken}`]);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(res);
    });

    it('4) Rechaza con 401 ante falta de credenciales o cookie inválida/expirada/revocada', async () => {
      const resWithoutCookie = await request(app.getHttpServer()).get(
        '/api/auth/organizations',
      );
      expect(resWithoutCookie.status).toBe(401);
      expectClearedCookie(resWithoutCookie);

      const user = await createDbUser();
      const { rawToken: revokedToken } = await createDbRefreshToken({
        userId: user.id,
        revokedAt: new Date(),
      });
      const resRevoked = await request(app.getHttpServer())
        .get('/api/auth/organizations')
        .set('Cookie', [`nexo_rt=${revokedToken}`]);
      expect(resRevoked.status).toBe(401);
      expectClearedCookie(resRevoked);
    });
  });
});
