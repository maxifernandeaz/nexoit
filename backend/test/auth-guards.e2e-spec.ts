import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AuditLog } from '../src/database/entities/audit-log.entity.js';
import { RefreshToken } from '../src/database/entities/refresh-token.entity.js';
import { User } from '../src/database/entities/user.entity.js';
import { CSRF_HEADERS, CSRF_ORIGIN } from './helpers/csrf.js';
import { truncateAll } from './helpers/test-db.js';

type SeededSession = {
  userId: string;
  rawToken: string;
  refreshToken: RefreshToken;
};

describe('Auth guards (e2e)', () => {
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

  async function createDbUser(): Promise<User> {
    const repo = dataSource.getRepository(User);
    return await repo.save(
      repo.create({
        id: randomUUID(),
        email: `user-${randomUUID()}@example.com`,
        passwordHash: 'dummy-hash',
        fullName: 'Guards Test User',
        platformRole: null,
        isActive: true,
        sessionVersion: 1,
      }),
    );
  }

  async function seedSession(): Promise<SeededSession> {
    const user = await createDbUser();
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const repo = dataSource.getRepository(RefreshToken);
    const refreshToken = await repo.save(
      repo.create({
        id: randomUUID(),
        userId: user.id,
        familyId: randomUUID(),
        tokenHash,
        organizationId: null,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        revokedAt: null,
      }),
    );

    return { userId: user.id, rawToken, refreshToken };
  }

  function expectForbidden(res: request.Response): void {
    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      statusCode: 403,
      message: 'Origen no permitido',
    });
    expect(res.headers['set-cookie']).toBeUndefined();
  }

  function expectUnauthorizedCleared(res: request.Response): void {
    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      statusCode: 401,
      message: 'Sesión inválida o expirada',
    });
    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();
    const cookieHeader = Array.isArray(cookies)
      ? cookies.join('; ')
      : String(cookies);
    expect(cookieHeader).toContain('nexo_rt=;');
    expect(cookieHeader.toLowerCase()).toContain('path=/api/auth');
  }

  async function expectSessionUntouched(session: SeededSession): Promise<void> {
    const tokens = await dataSource
      .getRepository(RefreshToken)
      .findBy({ familyId: session.refreshToken.familyId });

    expect(tokens).toHaveLength(1);
    expect(tokens[0].id).toBe(session.refreshToken.id);
    expect(tokens[0].revokedAt).toBeNull();
  }

  describe('CSRF en POST /api/auth/refresh', () => {
    it('rechaza con 403 un Origin no permitido sin tocar la sesión', async () => {
      const session = await seedSession();

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${session.rawToken}`])
        .set('Origin', 'http://evil.example.com')
        .set('X-CSRF-Protection', '1');

      expectForbidden(res);
      await expectSessionUntouched(session);
    });

    it('rechaza con 403 un intento de bypass por prefijo del Origin permitido', async () => {
      const session = await seedSession();

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${session.rawToken}`])
        .set('Origin', `${CSRF_ORIGIN}.evil.com`)
        .set('X-CSRF-Protection', '1');

      expectForbidden(res);
      await expectSessionUntouched(session);
    });

    it('rechaza con 403 un Origin malformado', async () => {
      const session = await seedSession();

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${session.rawToken}`])
        .set('Origin', 'no-es-una-url')
        .set('X-CSRF-Protection', '1');

      expectForbidden(res);
      await expectSessionUntouched(session);
    });

    it('rechaza con 403 cuando falta X-CSRF-Protection', async () => {
      const session = await seedSession();

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${session.rawToken}`])
        .set('Origin', CSRF_ORIGIN);

      expectForbidden(res);
      await expectSessionUntouched(session);
    });

    it('rechaza con 403 cuando X-CSRF-Protection es inválida', async () => {
      const session = await seedSession();

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${session.rawToken}`])
        .set('Origin', CSRF_ORIGIN)
        .set('X-CSRF-Protection', '0');

      expectForbidden(res);
      await expectSessionUntouched(session);
    });
  });

  describe('CSRF en POST /api/auth/logout', () => {
    it('rechaza con 403 un Origin no permitido sin revocar ni limpiar la cookie', async () => {
      const session = await seedSession();

      const res = await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Cookie', [`nexo_rt=${session.rawToken}`])
        .set('Origin', 'http://evil.example.com')
        .set('X-CSRF-Protection', '1');

      expectForbidden(res);
      await expectSessionUntouched(session);

      const auditLogs = await dataSource
        .getRepository(AuditLog)
        .findBy({ action: 'auth.logout' });
      expect(auditLogs).toHaveLength(0);
    });

    it('rechaza con 403 un intento de bypass por prefijo', async () => {
      const session = await seedSession();

      const res = await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Cookie', [`nexo_rt=${session.rawToken}`])
        .set('Origin', `${CSRF_ORIGIN}.evil.com`)
        .set('X-CSRF-Protection', '1');

      expectForbidden(res);
      await expectSessionUntouched(session);
    });

    it('rechaza con 403 cuando falta X-CSRF-Protection', async () => {
      const session = await seedSession();

      const res = await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Cookie', [`nexo_rt=${session.rawToken}`])
        .set('Origin', CSRF_ORIGIN);

      expectForbidden(res);
      await expectSessionUntouched(session);
    });
  });

  describe('CSRF en POST /api/auth/organizations/select', () => {
    it('rechaza con 403 un Origin no permitido sin tocar la sesión', async () => {
      const session = await seedSession();

      const res = await request(app.getHttpServer())
        .post('/api/auth/organizations/select')
        .set('Cookie', [`nexo_rt=${session.rawToken}`])
        .set('Origin', 'http://evil.example.com')
        .set('X-CSRF-Protection', '1')
        .send({ organizationId: randomUUID() });

      expectForbidden(res);
      await expectSessionUntouched(session);
    });

    it('rechaza con 403 un intento de bypass por prefijo', async () => {
      const session = await seedSession();

      const res = await request(app.getHttpServer())
        .post('/api/auth/organizations/select')
        .set('Cookie', [`nexo_rt=${session.rawToken}`])
        .set('Origin', `${CSRF_ORIGIN}.evil.com`)
        .set('X-CSRF-Protection', '1')
        .send({ organizationId: randomUUID() });

      expectForbidden(res);
      await expectSessionUntouched(session);
    });

    it('rechaza con 403 cuando falta X-CSRF-Protection', async () => {
      const session = await seedSession();

      const res = await request(app.getHttpServer())
        .post('/api/auth/organizations/select')
        .set('Cookie', [`nexo_rt=${session.rawToken}`])
        .set('Origin', CSRF_ORIGIN)
        .send({ organizationId: randomUUID() });

      expectForbidden(res);
      await expectSessionUntouched(session);
    });

    it('rechaza con 403 cuando X-CSRF-Protection es inválida', async () => {
      const session = await seedSession();

      const res = await request(app.getHttpServer())
        .post('/api/auth/organizations/select')
        .set('Cookie', [`nexo_rt=${session.rawToken}`])
        .set('Origin', CSRF_ORIGIN)
        .set('X-CSRF-Protection', 'yes')
        .send({ organizationId: randomUUID() });

      expectForbidden(res);
      await expectSessionUntouched(session);
    });
  });

  describe('SessionCookieGuard en endpoints con cookie', () => {
    it('GET /api/auth/me sin cookie responde 401 y limpia la cookie', async () => {
      const res = await request(app.getHttpServer()).get('/api/auth/me');
      expectUnauthorizedCleared(res);
    });

    it('GET /api/auth/me con cookie vacía responde 401 y limpia la cookie', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', ['nexo_rt=']);
      expectUnauthorizedCleared(res);
    });

    it('GET /api/auth/organizations sin cookie responde 401 y limpia la cookie', async () => {
      const res = await request(app.getHttpServer()).get(
        '/api/auth/organizations',
      );
      expectUnauthorizedCleared(res);
    });

    it('GET /api/auth/organizations con cookie vacía responde 401 y limpia la cookie', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/auth/organizations')
        .set('Cookie', ['nexo_rt=']);
      expectUnauthorizedCleared(res);
    });

    it('POST /api/auth/refresh sin cookie responde 401 y limpia la cookie', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set(CSRF_HEADERS);
      expectUnauthorizedCleared(res);
    });

    it('POST /api/auth/refresh con cookie vacía responde 401 y limpia la cookie', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set(CSRF_HEADERS)
        .set('Cookie', ['nexo_rt=']);
      expectUnauthorizedCleared(res);
    });

    it('POST /api/auth/organizations/select sin cookie responde 401 y limpia la cookie', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/organizations/select')
        .set(CSRF_HEADERS)
        .send({ organizationId: randomUUID() });
      expectUnauthorizedCleared(res);
    });

    it('POST /api/auth/organizations/select con cookie vacía responde 401 y limpia la cookie', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/organizations/select')
        .set(CSRF_HEADERS)
        .set('Cookie', ['nexo_rt='])
        .send({ organizationId: randomUUID() });
      expectUnauthorizedCleared(res);
    });
  });

  describe('Logout idempotente y CSRF', () => {
    it('responde 204 sin cookie cuando las cabeceras CSRF son válidas', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set(CSRF_HEADERS);

      expect(res.status).toBe(204);
      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      const cookieHeader = Array.isArray(cookies)
        ? cookies.join('; ')
        : String(cookies);
      expect(cookieHeader).toContain('nexo_rt=;');
    });

    it('responde 403 sin cabeceras CSRF y no limpia la cookie ni revoca la sesión', async () => {
      const session = await seedSession();

      const res = await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Cookie', [`nexo_rt=${session.rawToken}`]);

      expectForbidden(res);
      await expectSessionUntouched(session);
    });
  });
});
