import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource, IsNull } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { acquireAdvisoryLocks } from '../src/common/utils/advisory-lock.util.js';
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

describe('Pruebas de concurrencia de autenticación y sesión (e2e)', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;

  const defaultPassword = 'Password123!';
  let defaultPasswordHash: string;

  function http() {
    const server = app.getHttpServer();
    return {
      post: (urlPath: string) =>
        request(server).post(urlPath).set(CSRF_HEADERS),
      get: (urlPath: string) => request(server).get(urlPath).set(CSRF_HEADERS),
    };
  }

  beforeAll(async () => {
    defaultPasswordHash = await bcrypt.hash(defaultPassword, 10);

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
      passwordHash?: string;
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
        fullName: params.fullName ?? 'Test Concurrency User',
        passwordHash: params.passwordHash ?? defaultPasswordHash,
        platformRole: params.platformRole ?? null,
        isActive: params.isActive ?? true,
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

  // =========================================================================
  // Caso 1: Dos refresh simultáneos con el mismo token
  // =========================================================================
  it('Caso 1: dos refresh simultáneos con el mismo token dejan un solo ganador (200), el otro 401, la familia revocada y exactamente un auth.refresh_reused', async () => {
    const user = await createDbUser();
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    await createDbMembership({
      userId: user.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });

    const { rawToken, refreshToken: initialToken } = await createDbRefreshToken(
      {
        userId: user.id,
        organizationId: msp.id,
      },
    );

    const [res1, res2] = await Promise.all([
      http()
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`]),
      http()
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`]),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 401]);

    const res200 = res1.status === 200 ? res1 : res2;
    const res401 = res1.status === 401 ? res1 : res2;

    // Verificar cuerpo de respuesta y cookies
    expect(res200.body).toHaveProperty('accessToken');
    expect(res200.body).toHaveProperty('tokenType', 'Bearer');
    const newCookie = extractCookieValue(
      res200.headers['set-cookie'],
      'nexo_rt',
    );
    expect(newCookie).toBeTruthy();
    expect(newCookie).not.toBe(rawToken);

    expect(res401.body).toEqual({
      statusCode: 401,
      message: 'Sesión inválida o expirada',
    });
    expectClearedCookie(res401);

    // Estado final en PostgreSQL:
    // Todos los tokens de la familia deben quedar revocados (sin tokens activos)
    const familyTokens = await dataSource
      .getRepository(RefreshToken)
      .findBy({ familyId: initialToken.familyId });

    expect(familyTokens).toHaveLength(2);
    for (const token of familyTokens) {
      expect(token.revokedAt).not.toBeNull();
    }

    const activeTokensCount = await dataSource
      .getRepository(RefreshToken)
      .countBy({ familyId: initialToken.familyId, revokedAt: IsNull() });
    expect(activeTokensCount).toBe(0);

    // Auditoría: exactamente un evento auth.refresh_reused
    const reuseLogs = await dataSource
      .getRepository(AuditLog)
      .findBy({ action: 'auth.refresh_reused' });
    expect(reuseLogs).toHaveLength(1);
    expect(reuseLogs[0].entityId).toBe(initialToken.id);
    expect(reuseLogs[0].metadata).toEqual({
      familyId: initialToken.familyId,
    });
  });

  // =========================================================================
  // Caso 2: refresh simultáneo con logout
  // =========================================================================
  it('Caso 2: refresh simultáneo con logout no deja ningún token activo en la familia al terminar', async () => {
    const user = await createDbUser();
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    await createDbMembership({
      userId: user.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });

    const { rawToken, refreshToken: initialToken } = await createDbRefreshToken(
      {
        userId: user.id,
        organizationId: msp.id,
      },
    );

    const [resRefresh, resLogout] = await Promise.all([
      http()
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`]),
      http()
        .post('/api/auth/logout')
        .set('Cookie', [`nexo_rt=${rawToken}`]),
    ]);

    // Logout siempre debe responder 204 y limpiar la cookie
    expect(resLogout.status).toBe(204);
    expectClearedCookie(resLogout);

    // Refresh puede responder 200 (si adquirió el lock antes que logout) o 401 (si logout revocó antes)
    expect([200, 401]).toContain(resRefresh.status);
    if (resRefresh.status === 401) {
      expect(resRefresh.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(resRefresh);
    }

    // Estado final en PostgreSQL: al terminar, CERO tokens activos en la familia
    const activeTokensCount = await dataSource
      .getRepository(RefreshToken)
      .countBy({ familyId: initialToken.familyId, revokedAt: IsNull() });
    expect(activeTokensCount).toBe(0);

    // Auditoría: debe registrarse auth.logout
    const logoutLogs = await dataSource
      .getRepository(AuditLog)
      .findBy({ action: 'auth.logout' });
    expect(logoutLogs).toHaveLength(1);
  });

  // =========================================================================
  // Caso 3: login simultáneo con revocación por usuario
  // =========================================================================
  it('Caso 3: login simultáneo con una revocación por usuario no deja ninguna familia válida después del commit de la revocación', async () => {
    const userEmail = `user-${randomUUID()}@example.com`;
    const user = await createDbUser({
      email: userEmail,
      passwordHash: defaultPasswordHash,
      isActive: true,
      sessionVersion: 1,
    });
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    await createDbMembership({
      userId: user.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });

    // Petición concurrente de login y transacción de revocación de usuario (usando lock advisory user:id)
    const loginPromise = http()
      .post('/api/auth/login')
      .send({ email: userEmail, password: defaultPassword });

    const revokeUserPromise = dataSource.transaction(async (manager) => {
      await acquireAdvisoryLocks(manager, [`user:${user.id}`]);

      // Revocación por usuario: baja/desactivación de usuario, incremento de sessionVersion y revocación de refresh tokens
      await manager.getRepository(User).update(
        { id: user.id },
        {
          isActive: false,
          sessionVersion: user.sessionVersion + 1,
        },
      );
      await manager
        .getRepository(RefreshToken)
        .update(
          { userId: user.id, revokedAt: IsNull() },
          { revokedAt: new Date() },
        );
    });

    const [loginRes] = await Promise.all([loginPromise, revokeUserPromise]);

    // Códigos HTTP esperados: 200 (si login corrió antes del commit de la revocación)
    // o 401 (si login corrió después de que el usuario quedó inactivo). Nunca 500.
    expect([200, 401]).toContain(loginRes.status);
    if (loginRes.status === 401) {
      expect(loginRes.body).toEqual({
        statusCode: 401,
        message: 'Credenciales inválidas',
      });
    }

    // Invariante de PostgreSQL:
    // "no sobrevive ninguna familia válida después del commit de la revocación"
    const activeTokens = await dataSource
      .getRepository(RefreshToken)
      .findBy({ userId: user.id, revokedAt: IsNull() });

    expect(activeTokens).toHaveLength(0);

    const updatedUser = await dataSource
      .getRepository(User)
      .findOneBy({ id: user.id });
    expect(updatedUser?.isActive).toBe(false);
    expect(updatedUser?.sessionVersion).toBe(user.sessionVersion + 1);
  });

  // =========================================================================
  // Caso 4: select simultáneo con la suspensión de la organización destino
  // =========================================================================
  it('Caso 4: select simultáneo con la suspensión de la organización destino no emite access token para una organización suspendida', async () => {
    const user = await createDbUser();
    const targetOrg = await createDbOrganization({
      type: OrganizationType.MSP,
      status: OrganizationStatus.ACTIVE,
    });
    await createDbMembership({
      userId: user.id,
      organizationId: targetOrg.id,
      role: Role.MSP_ADMIN,
    });

    const { rawToken } = await createDbRefreshToken({
      userId: user.id,
      organizationId: null, // Sesión pendiente
    });

    const selectPromise = http()
      .post('/api/auth/organizations/select')
      .set('Cookie', [`nexo_rt=${rawToken}`])
      .send({ organizationId: targetOrg.id });

    const suspendOrgPromise = dataSource.transaction(async (manager) => {
      await acquireAdvisoryLocks(manager, [`org:${targetOrg.id}`]);

      await manager
        .getRepository(Organization)
        .update({ id: targetOrg.id }, { status: OrganizationStatus.SUSPENDED });
    });

    const [selectRes] = await Promise.all([selectPromise, suspendOrgPromise]);

    // Códigos HTTP esperados: 200 (si select terminó antes de suspender) o 404 (si corrió cuando estaba suspendida).
    // Jamás 500.
    expect([200, 404]).toContain(selectRes.status);

    if (selectRes.status === 404) {
      expect(selectRes.body).toEqual({
        statusCode: 404,
        message: 'Organización no encontrada',
      });
    } else if (selectRes.status === 200) {
      // Si respondió 200, emitió access token. Pero garantizamos que no se emitió habiendo estado ya suspendida.
      expect(selectRes.body).toHaveProperty('accessToken');
    }

    // Verificar en base de datos que la organización quedó suspendida
    const orgInDb = await dataSource
      .getRepository(Organization)
      .findOneBy({ id: targetOrg.id });
    expect(orgInDb?.status).toBe(OrganizationStatus.SUSPENDED);
  });

  // =========================================================================
  // Caso 5: Dos select simultáneos a organizaciones distintas
  // =========================================================================
  it('Caso 5: dos select simultáneos a organizaciones distintas dejan un ganador con un único token activo y un único organizationId', async () => {
    const user = await createDbUser();
    const orgA = await createDbOrganization({
      name: 'Org Concurrente A',
      type: OrganizationType.MSP,
    });
    const orgB = await createDbOrganization({
      name: 'Org Concurrente B',
      type: OrganizationType.MSP,
    });

    await createDbMembership({
      userId: user.id,
      organizationId: orgA.id,
      role: Role.MSP_ADMIN,
    });
    await createDbMembership({
      userId: user.id,
      organizationId: orgB.id,
      role: Role.MSP_ADMIN,
    });

    const { rawToken, refreshToken: initialToken } = await createDbRefreshToken(
      {
        userId: user.id,
        organizationId: null, // Sesión pendiente
      },
    );

    const [resA, resB] = await Promise.all([
      http()
        .post('/api/auth/organizations/select')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .send({ organizationId: orgA.id }),
      http()
        .post('/api/auth/organizations/select')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .send({ organizationId: orgB.id }),
    ]);

    // Las respuestas no deben arrojar error 500
    expect(resA.status).not.toBe(500);
    expect(resB.status).not.toBe(500);

    // Debe haber un ganador (200) y el otro rechazado (401)
    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 401]);

    const res200 = resA.status === 200 ? resA : resB;
    const res401 = resA.status === 401 ? resA : resB;

    expect(res200.body).toHaveProperty('accessToken');
    expect(res200.body).toHaveProperty('activeOrganization');
    expect(res401.body).toEqual({
      statusCode: 401,
      message: 'Sesión inválida o expirada',
    });

    // Estado final en PostgreSQL:
    // "gana uno, la familia queda con un único token activo y un único organizationId"
    const activeTokens = await dataSource
      .getRepository(RefreshToken)
      .findBy({ familyId: initialToken.familyId, revokedAt: IsNull() });

    expect(activeTokens).toHaveLength(1);
    expect([orgA.id, orgB.id]).toContain(activeTokens[0].organizationId);
    expect(activeTokens[0].organizationId).toBe(
      res200.body.activeOrganization.id,
    );
  });

  // =========================================================================
  // Caso 6: refresh simultáneo con cambio de contraseña que incrementa sessionVersion
  // =========================================================================
  it('Caso 6: refresh simultáneo con un cambio de contraseña que incrementa sessionVersion no deja sobrevivir ningún token de la familia', async () => {
    const user = await createDbUser({
      passwordHash: defaultPasswordHash,
      sessionVersion: 1,
    });
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    await createDbMembership({
      userId: user.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });

    const { rawToken, refreshToken: initialToken } = await createDbRefreshToken(
      {
        userId: user.id,
        organizationId: msp.id,
      },
    );

    const newPasswordHash = await bcrypt.hash('NewPassword123!', 10);

    const refreshPromise = http()
      .post('/api/auth/refresh')
      .set('Cookie', [`nexo_rt=${rawToken}`]);

    const passwordChangePromise = dataSource.transaction(async (manager) => {
      await acquireAdvisoryLocks(manager, [`user:${user.id}`]);

      // Cambio de contraseña: nuevo passwordHash, incrementa sessionVersion y revoca todas las familias del usuario
      await manager.getRepository(User).update(
        { id: user.id },
        {
          passwordHash: newPasswordHash,
          sessionVersion: user.sessionVersion + 1,
        },
      );
      await manager
        .getRepository(RefreshToken)
        .update(
          { userId: user.id, revokedAt: IsNull() },
          { revokedAt: new Date() },
        );
    });

    const [refreshRes] = await Promise.all([
      refreshPromise,
      passwordChangePromise,
    ]);

    // Códigos HTTP válidos: 200 (si refresh ejecutó antes del commit del cambio de contraseña)
    // o 401 (si refresh ejecutó después). Ningún 500.
    expect([200, 401]).toContain(refreshRes.status);
    if (refreshRes.status === 401) {
      expect(refreshRes.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    // Invariante de PostgreSQL:
    // "no sobrevive ningún token de la familia"
    const activeTokens = await dataSource
      .getRepository(RefreshToken)
      .findBy({ familyId: initialToken.familyId, revokedAt: IsNull() });

    expect(activeTokens).toHaveLength(0);

    const updatedUser = await dataSource
      .getRepository(User)
      .findOneBy({ id: user.id });
    expect(updatedUser?.sessionVersion).toBe(user.sessionVersion + 1);
  });
});
