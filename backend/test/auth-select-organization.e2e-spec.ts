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
import { TokenService } from '../src/modules/auth/token.service.js';
import { truncateAll } from './helpers/test-db.js';
import { CSRF_HEADERS } from './helpers/csrf.js';

describe('POST /api/auth/organizations/select (e2e)', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let tokenService: TokenService;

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

  async function createDbOrganization(
    params: {
      name?: string;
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
        slug: `slug-${id}`,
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

  function extractCookieValue(
    setCookieHeader: string[] | string | undefined,
    cookieName: string,
  ): string | null {
    if (!setCookieHeader) return null;
    const headers = Array.isArray(setCookieHeader)
      ? setCookieHeader
      : [setCookieHeader];
    for (const header of headers) {
      const match = header.match(new RegExp(`^${cookieName}=([^;]+)`));
      if (match) return match[1];
    }
    return null;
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
    expect(cookieHeader.toLowerCase()).toContain('samesite=lax');
  }

  function expectNoSetCookie(res: request.Response) {
    expect(res.headers['set-cookie']).toBeUndefined();
  }

  function select(orgId: string, rawToken?: string) {
    const req = http().post(
      '/api/auth/organizations/select',
    );
    if (rawToken !== undefined) {
      req.set('Cookie', [`nexo_rt=${rawToken}`]);
    }
    return req.send({ organizationId: orgId });
  }

  describe('Selección inicial exitosa desde sesión pendiente', () => {
    it('MSP: 200, accessToken con los 10 claims, cookie rotada y token anterior revocado', async () => {
      const user = await createDbUser({ fullName: 'MSP Selector' });
      const msp = await createDbOrganization({
        name: 'MSP Select',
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

      const res = await select(msp.id, rawToken).expect(200);

      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.expiresIn).toBe(900);
      expect(res.body.tokenType).toBe('Bearer');
      expect(res.body.requiresOrganizationSelection).toBe(false);
      expect(res.body.user).toEqual({
        id: user.id,
        email: user.email,
        fullName: 'MSP Selector',
        platformRole: null,
      });
      expect(res.body.activeOrganization).toEqual({
        id: msp.id,
        name: msp.name,
        slug: msp.slug,
        type: OrganizationType.MSP,
        mspId: msp.id,
        role: Role.MSP_ADMIN,
      });
      expect(res.body.organizations).toHaveLength(1);

      const payload = tokenService.verifyAccessToken(res.body.accessToken);
      expect(Object.keys(payload).sort()).toEqual(
        [
          'exp',
          'iat',
          'jti',
          'mspId',
          'orgId',
          'platformRole',
          'role',
          'sub',
          'typ',
          'ver',
        ].sort(),
      );
      expect(payload.sub).toBe(user.id);
      expect(payload.orgId).toBe(msp.id);
      expect(payload.mspId).toBe(msp.id);
      expect(payload.role).toBe(Role.MSP_ADMIN);
      expect(payload.platformRole).toBeNull();
      expect(payload.ver).toBe(user.sessionVersion);
      expect(payload.typ).toBe('access');

      const newRawToken = extractCookieValue(
        res.headers['set-cookie'],
        'nexo_rt',
      );
      expect(newRawToken).toBeDefined();
      expect(newRawToken).not.toBe(rawToken);

      const oldTokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: initialToken.id });
      expect(oldTokenInDb?.revokedAt).not.toBeNull();

      const newHash = createHash('sha256')
        .update(newRawToken!)
        .digest('hex');
      const newTokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ tokenHash: newHash });
      expect(newTokenInDb).toBeDefined();
      expect(newTokenInDb?.familyId).toBe(initialToken.familyId);
      expect(newTokenInDb?.organizationId).toBe(msp.id);
      expect(newTokenInDb?.revokedAt).toBeNull();
    });

    it('CLIENT hija de MSP: aplica precedencia de rol de la MSP y deriva mspId correctamente', async () => {
      const user = await createDbUser({ fullName: 'Client Selector' });
      const msp = await createDbOrganization({
        name: 'Parent MSP',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Child Client',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_TECHNICIAN,
      });
      await createDbMembership({
        userId: user.id,
        organizationId: client.id,
        role: Role.CLIENT_ADMIN,
      });
      const { rawToken } = await createDbRefreshToken({
        userId: user.id,
        organizationId: null,
      });

      const res = await select(client.id, rawToken).expect(200);

      expect(res.body.requiresOrganizationSelection).toBe(false);
      expect(res.body.activeOrganization).toEqual({
        id: client.id,
        name: client.name,
        slug: client.slug,
        type: OrganizationType.CLIENT,
        mspId: msp.id,
        role: Role.MSP_TECHNICIAN,
      });

      const payload = tokenService.verifyAccessToken(res.body.accessToken);
      expect(payload.orgId).toBe(client.id);
      expect(payload.mspId).toBe(msp.id);
      expect(payload.role).toBe(Role.MSP_TECHNICIAN);

      const clientInList = res.body.organizations.find(
        (o: { id: string }) => o.id === client.id,
      );
      expect(clientInList.role).toBe(Role.MSP_TECHNICIAN);
    });
  });

  describe('Cambio de organización activa', () => {
    it('cambia de una organización activa a otra válida con nuevo accessToken y rotación', async () => {
      const user = await createDbUser();
      const mspA = await createDbOrganization({
        name: 'MSP Alpha',
        type: OrganizationType.MSP,
      });
      const mspB = await createDbOrganization({
        name: 'MSP Beta',
        type: OrganizationType.MSP,
      });
      await createDbMembership({
        userId: user.id,
        organizationId: mspA.id,
        role: Role.MSP_ADMIN,
      });
      await createDbMembership({
        userId: user.id,
        organizationId: mspB.id,
        role: Role.MSP_TECHNICIAN,
      });
      const { rawToken, refreshToken: initialToken } =
        await createDbRefreshToken({
          userId: user.id,
          organizationId: mspA.id,
        });

      const res = await select(mspB.id, rawToken).expect(200);

      expect(res.body.activeOrganization).toEqual({
        id: mspB.id,
        name: mspB.name,
        slug: mspB.slug,
        type: OrganizationType.MSP,
        mspId: mspB.id,
        role: Role.MSP_TECHNICIAN,
      });

      const payload = tokenService.verifyAccessToken(res.body.accessToken);
      expect(payload.orgId).toBe(mspB.id);
      expect(payload.mspId).toBe(mspB.id);
      expect(payload.role).toBe(Role.MSP_TECHNICIAN);

      const newRawToken = extractCookieValue(
        res.headers['set-cookie'],
        'nexo_rt',
      );
      expect(newRawToken).not.toBe(rawToken);

      const oldTokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: initialToken.id });
      expect(oldTokenInDb?.revokedAt).not.toBeNull();

      const newHash = createHash('sha256')
        .update(newRawToken!)
        .digest('hex');
      const newTokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ tokenHash: newHash });
      expect(newTokenInDb?.organizationId).toBe(mspB.id);
      expect(newTokenInDb?.familyId).toBe(initialToken.familyId);
    });
  });

  describe('404 fuera de ámbito', () => {
    it('responde 404 sin limpiar cookie y mantiene el token válido para otro intento', async () => {
      const user = await createDbUser();
      const ownMsp = await createDbOrganization({
        name: 'Own MSP',
        type: OrganizationType.MSP,
      });
      await createDbMembership({
        userId: user.id,
        organizationId: ownMsp.id,
        role: Role.MSP_ADMIN,
      });

      const foreignMsp = await createDbOrganization({
        name: 'Foreign MSP',
        type: OrganizationType.MSP,
      });

      const suspendedMsp = await createDbOrganization({
        name: 'Suspended MSP',
        type: OrganizationType.MSP,
        status: OrganizationStatus.SUSPENDED,
      });
      await createDbMembership({
        userId: user.id,
        organizationId: suspendedMsp.id,
        role: Role.MSP_ADMIN,
      });

      const deletedMsp = await createDbOrganization({
        name: 'Deleted MSP',
        type: OrganizationType.MSP,
        deletedAt: new Date(),
      });
      await createDbMembership({
        userId: user.id,
        organizationId: deletedMsp.id,
        role: Role.MSP_ADMIN,
      });

      const { rawToken, refreshToken: initialToken } =
        await createDbRefreshToken({
          userId: user.id,
          organizationId: null,
        });

      const nonexistentId = randomUUID();
      const attempts = [nonexistentId, foreignMsp.id, suspendedMsp.id, deletedMsp.id];

      for (const targetId of attempts) {
        const res = await select(targetId, rawToken).expect(404);
        expect(res.body).toEqual({
          statusCode: 404,
          message: 'Organización no encontrada',
        });
        expectNoSetCookie(res);
      }

      // El token actual no fue rotado ni revocado
      const tokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: initialToken.id });
      expect(tokenInDb?.revokedAt).toBeNull();

      // Un intento posterior con la misma cookie sigue siendo válido
      const success = await select(ownMsp.id, rawToken).expect(200);
      expect(success.body.activeOrganization.id).toBe(ownMsp.id);

      const auditLogs = await dataSource
        .getRepository(AuditLog)
        .findBy({ action: 'auth.cross_tenant_denied' });
      expect(auditLogs).toHaveLength(attempts.length);
    });
  });

  describe('400 validación del DTO', () => {
    it('rechaza organizationId que no es UUID', async () => {
      const user = await createDbUser();
      const { rawToken } = await createDbRefreshToken({ userId: user.id });

      const res = await select('not-a-uuid', rawToken).expect(400);
      expect(res.body.statusCode).toBe(400);
    });

    it('rechaza campos extra no declarados', async () => {
      const user = await createDbUser();
      const { rawToken } = await createDbRefreshToken({ userId: user.id });

      const res = await http()
        .post('/api/auth/organizations/select')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .send({ organizationId: randomUUID(), extra: 'forbidden' })
        .expect(400);

      expect(res.body.statusCode).toBe(400);
    });
  });

  describe('401 sesión inválida', () => {
    it('responde 401 y limpia cookie si no hay cookie nexo_rt', async () => {
      const res = await http()
        .post('/api/auth/organizations/select')
        .send({ organizationId: randomUUID() })
        .expect(401);

      expect(res.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(res);
    });

    it('responde 401, limpia cookie y revoca la familia si el token expiró', async () => {
      const user = await createDbUser();
      const msp = await createDbOrganization({ type: OrganizationType.MSP });
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: user.id,
        organizationId: null,
        expiresAt: new Date(Date.now() - 1000),
      });

      const res = await select(msp.id, rawToken).expect(401);
      expect(res.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(res);

      const tokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: refreshToken.id });
      expect(tokenInDb?.revokedAt).not.toBeNull();
    });

    it('responde 401, limpia cookie y revoca la familia si el usuario fue desactivado', async () => {
      const user = await createDbUser({ isActive: false });
      const msp = await createDbOrganization({ type: OrganizationType.MSP });
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: user.id,
        organizationId: null,
      });

      const res = await select(msp.id, rawToken).expect(401);
      expect(res.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(res);

      const tokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: refreshToken.id });
      expect(tokenInDb?.revokedAt).not.toBeNull();
    });

    it('detecta reúso, revoca la familia y audita auth.refresh_reused', async () => {
      const user = await createDbUser();
      const msp = await createDbOrganization({
        name: 'Reuse MSP',
        type: OrganizationType.MSP,
      });
      await createDbMembership({
        userId: user.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      const { rawToken: token1, refreshToken: dbToken1 } =
        await createDbRefreshToken({
          userId: user.id,
          organizationId: null,
        });

      const first = await select(msp.id, token1).expect(200);
      const token2 = extractCookieValue(first.headers['set-cookie'], 'nexo_rt');
      expect(token2).toBeDefined();

      const reuse = await select(msp.id, token1).expect(401);
      expect(reuse.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(reuse);

      const familyTokens = await dataSource
        .getRepository(RefreshToken)
        .findBy({ familyId: dbToken1.familyId });
      expect(familyTokens).toHaveLength(2);
      for (const t of familyTokens) {
        expect(t.revokedAt).not.toBeNull();
      }

      const auditLogs = await dataSource
        .getRepository(AuditLog)
        .findBy({ action: 'auth.refresh_reused' });
      expect(auditLogs).toHaveLength(1);
      expect(auditLogs[0].entityType).toBe('RefreshToken');
      expect(auditLogs[0].entityId).toBe(dbToken1.id);
      expect(auditLogs[0].metadata).toEqual({ familyId: dbToken1.familyId });

      // El token rotado también queda inservible
      await select(msp.id, token2!).expect(401);
    });
  });

  describe('PLATFORM_ADMIN', () => {
    it('responde 404 sin rotar ni revocar su sesión y sin limpiar la cookie', async () => {
      const admin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
        fullName: 'Platform Admin',
      });
      const msp = await createDbOrganization({ type: OrganizationType.MSP });
      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: admin.id,
        organizationId: null,
      });

      const res = await select(msp.id, rawToken).expect(404);
      expect(res.body).toEqual({
        statusCode: 404,
        message: 'Organización no encontrada',
      });
      expectNoSetCookie(res);

      const tokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: refreshToken.id });
      expect(tokenInDb?.revokedAt).toBeNull();

      const tokensInFamily = await dataSource
        .getRepository(RefreshToken)
        .findBy({ familyId: refreshToken.familyId });
      expect(tokensInFamily).toHaveLength(1);
      expect(tokensInFamily[0].revokedAt).toBeNull();
    });
  });
});
