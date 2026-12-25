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
import { AuditLog } from '../src/database/entities/audit-log.entity.js';
import { Membership } from '../src/database/entities/membership.entity.js';
import { Organization } from '../src/database/entities/organization.entity.js';
import { RefreshToken } from '../src/database/entities/refresh-token.entity.js';
import { User } from '../src/database/entities/user.entity.js';
import { truncateAll } from './helpers/test-db.js';
import { CSRF_HEADERS } from './helpers/csrf.js';

describe('POST /api/auth/logout (e2e)', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;

  function http() {
    const server = app.getHttpServer();
    return {
      post: (path: string) => request(server).post(path).set(CSRF_HEADERS),
      get: (path: string) => request(server).get(path).set(CSRF_HEADERS),
    };
  }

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
        sessionVersion: params.sessionVersion ?? 1,
      }),
    );
  }

  async function createDbOrganization(
    params: {
      type?: OrganizationType;
      status?: OrganizationStatus;
    } = {},
  ): Promise<Organization> {
    const repo = dataSource.getRepository(Organization);
    const id = randomUUID();
    return await repo.save(
      repo.create({
        id,
        name: `Org ${id.slice(0, 8)}`,
        slug: `slug-${id.slice(0, 8)}`,
        type: params.type ?? OrganizationType.MSP,
        status: params.status ?? OrganizationStatus.ACTIVE,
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

  function expectClearedCookie(res: request.Response): void {
    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();
    const cookieHeader = Array.isArray(cookies)
      ? cookies.join('; ')
      : String(cookies);
    expect(cookieHeader).toContain('nexo_rt=;');
    expect(cookieHeader.toLowerCase()).toContain('path=/api/auth');
    expect(cookieHeader.toLowerCase()).toContain('httponly');
    expect(cookieHeader.toLowerCase()).toContain('samesite=lax');
  }

  describe('Sesión de plataforma', () => {
    it('responde 204, limpia la cookie, revoca la familia, audita auth.logout y bloquea el refresh posterior', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: admin.id,
        organizationId: null,
      });

      const res = await http()
        .post('/api/auth/logout')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(204);

      expect(res.body).toEqual({});
      expectClearedCookie(res);

      const tokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: refreshToken.id });
      expect(tokenInDb?.revokedAt).not.toBeNull();

      const auditLogs = await dataSource
        .getRepository(AuditLog)
        .findBy({ action: 'auth.logout' });
      expect(auditLogs).toHaveLength(1);
      expect(auditLogs[0].entityType).toBe('RefreshToken');
      expect(auditLogs[0].entityId).toBe(refreshToken.id);
      expect(auditLogs[0].actorUserId).toBe(admin.id);
      expect(auditLogs[0].organizationId).toBeNull();
      expect(auditLogs[0].metadata).toEqual({
        familyId: refreshToken.familyId,
      });

      await http()
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(401);
    });
  });

  describe('Sesión pendiente de selección', () => {
    it('responde 204, revoca toda la familia, audita auth.logout y bloquea el refresh posterior', async () => {
      const user = await createDbUser();
      const mspOrg = await createDbOrganization({
        type: OrganizationType.MSP,
      });
      await createDbMembership({
        userId: user.id,
        organizationId: mspOrg.id,
        role: Role.MSP_TECHNICIAN,
      });

      const familyId = randomUUID();
      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: user.id,
        familyId,
        organizationId: null,
      });
      await createDbRefreshToken({
        userId: user.id,
        familyId,
        organizationId: null,
      });

      const res = await http()
        .post('/api/auth/logout')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(204);

      expectClearedCookie(res);

      const familyTokens = await dataSource
        .getRepository(RefreshToken)
        .findBy({ familyId });
      expect(familyTokens).toHaveLength(2);
      for (const token of familyTokens) {
        expect(token.revokedAt).not.toBeNull();
      }

      const auditLogs = await dataSource
        .getRepository(AuditLog)
        .findBy({ action: 'auth.logout' });
      expect(auditLogs).toHaveLength(1);
      expect(auditLogs[0].entityId).toBe(refreshToken.id);
      expect(auditLogs[0].organizationId).toBeNull();
      expect(auditLogs[0].metadata).toEqual({ familyId });

      await http()
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(401);
    });
  });

  describe('Sesión con organización activa', () => {
    it('responde 204, revoca la familia, audita con organizationId y bloquea el refresh posterior', async () => {
      const user = await createDbUser();
      const mspOrg = await createDbOrganization({
        type: OrganizationType.MSP,
      });
      await createDbMembership({
        userId: user.id,
        organizationId: mspOrg.id,
        role: Role.MSP_ADMIN,
      });

      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: user.id,
        organizationId: mspOrg.id,
      });

      const res = await http()
        .post('/api/auth/logout')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(204);

      expectClearedCookie(res);

      const tokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: refreshToken.id });
      expect(tokenInDb?.revokedAt).not.toBeNull();

      const auditLogs = await dataSource
        .getRepository(AuditLog)
        .findBy({ action: 'auth.logout' });
      expect(auditLogs).toHaveLength(1);
      expect(auditLogs[0].entityId).toBe(refreshToken.id);
      expect(auditLogs[0].organizationId).toBe(mspOrg.id);
      expect(auditLogs[0].metadata).toEqual({
        familyId: refreshToken.familyId,
      });

      await http()
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(401);
    });
  });

  describe('Idempotencia', () => {
    it('el segundo logout con la misma cookie revocada responde 204, limpia la cookie y no duplica auditoría', async () => {
      const user = await createDbUser();
      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: user.id,
      });

      const first = await http()
        .post('/api/auth/logout')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(204);
      expectClearedCookie(first);

      const auditAfterFirst = await dataSource
        .getRepository(AuditLog)
        .findBy({ action: 'auth.logout' });
      expect(auditAfterFirst).toHaveLength(1);

      const second = await http()
        .post('/api/auth/logout')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(204);
      expectClearedCookie(second);

      const auditAfterSecond = await dataSource
        .getRepository(AuditLog)
        .findBy({ action: 'auth.logout' });
      expect(auditAfterSecond).toHaveLength(1);

      const tokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: refreshToken.id });
      expect(tokenInDb?.revokedAt).not.toBeNull();
    });
  });

  describe('Cookie ausente, inexistente o expirada', () => {
    it('sin cookie nexo_rt responde 204, limpia la cookie y no audita', async () => {
      const res = await http().post('/api/auth/logout').expect(204);

      expectClearedCookie(res);

      const auditLogs = await dataSource
        .getRepository(AuditLog)
        .findBy({ action: 'auth.logout' });
      expect(auditLogs).toHaveLength(0);
    });

    it('con una cookie inexistente o corrupta responde 204, limpia la cookie y no audita', async () => {
      const fakeToken = randomBytes(32).toString('base64url');

      const res = await http()
        .post('/api/auth/logout')
        .set('Cookie', [`nexo_rt=${fakeToken}`])
        .expect(204);

      expectClearedCookie(res);

      const auditLogs = await dataSource
        .getRepository(AuditLog)
        .findBy({ action: 'auth.logout' });
      expect(auditLogs).toHaveLength(0);
    });

    it('con una cookie expirada responde 204, limpia la cookie y revoca la familia', async () => {
      const user = await createDbUser();
      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: user.id,
        expiresAt: new Date(Date.now() - 1000 * 60),
      });

      const res = await http()
        .post('/api/auth/logout')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(204);

      expectClearedCookie(res);

      const tokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: refreshToken.id });
      expect(tokenInDb?.revokedAt).not.toBeNull();

      const auditLogs = await dataSource
        .getRepository(AuditLog)
        .findBy({ action: 'auth.logout' });
      expect(auditLogs).toHaveLength(1);
      expect(auditLogs[0].entityId).toBe(refreshToken.id);
    });
  });
});
