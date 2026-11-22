import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { AuditLog } from '../src/database/entities/audit-log.entity.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import { truncateAll } from './helpers/test-db.js';

describe('POST /api/auth/refresh (e2e)', () => {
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

  describe('Rotación exitosa', () => {
    it('caso PLATFORM_ADMIN: 200, rota token, reemite accessToken de plataforma y organizations vacías', async () => {
      const userRepo = dataSource.getRepository(User);
      const admin = await userRepo.save(
        userRepo.create({
          id: randomUUID(),
          email: 'platform.admin@example.com',
          passwordHash: 'dummy',
          fullName: 'Super Admin',
          platformRole: Role.PLATFORM_ADMIN,
          isActive: true,
          sessionVersion: 1,
        }),
      );

      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: admin.id,
        organizationId: null,
      });

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(200);

      // Verificación de SessionResponseDto
      expect(res.body.tokenType).toBe('Bearer');
      expect(typeof res.body.accessToken).toBe('string');
      expect(res.body.expiresIn).toBe(900);
      expect(res.body.requiresOrganizationSelection).toBe(false);
      expect(res.body.activeOrganization).toBeNull();
      expect(res.body.organizations).toEqual([]);
      expect(res.body.user).toEqual({
        id: admin.id,
        email: admin.email,
        fullName: admin.fullName,
        platformRole: Role.PLATFORM_ADMIN,
      });

      // Validar claims del accessToken
      const payload = tokenService.verifyAccessToken(res.body.accessToken);
      expect(payload.sub).toBe(admin.id);
      expect(payload.orgId).toBeNull();
      expect(payload.mspId).toBeNull();
      expect(payload.role).toBeNull();
      expect(payload.platformRole).toBe(Role.PLATFORM_ADMIN);
      expect(payload.ver).toBe(admin.sessionVersion);

      // Nueva cookie nexo_rt emitida
      const newRawToken = extractCookieValue(
        res.headers['set-cookie'],
        'nexo_rt',
      );
      expect(newRawToken).toBeDefined();
      expect(newRawToken).not.toBe(rawToken);

      // Token anterior queda revocado
      const oldTokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: refreshToken.id });
      expect(oldTokenInDb?.revokedAt).not.toBeNull();

      // Nuevo token en DB activo en la misma familia
      const newHash = createHash('sha256')
        .update(newRawToken!)
        .digest('hex');
      const newTokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ tokenHash: newHash });
      expect(newTokenInDb).toBeDefined();
      expect(newTokenInDb?.familyId).toBe(refreshToken.familyId);
      expect(newTokenInDb?.revokedAt).toBeNull();
      expect(newTokenInDb?.organizationId).toBeNull();
    });

    it('caso sesión pendiente: 200, rota token, accessToken: null, requiresOrganizationSelection: true y lista actualizada', async () => {
      const userRepo = dataSource.getRepository(User);
      const orgRepo = dataSource.getRepository(Organization);
      const membershipRepo = dataSource.getRepository(Membership);

      const user = await userRepo.save(
        userRepo.create({
          id: randomUUID(),
          email: 'tecnico@msp.test',
          passwordHash: 'dummy',
          fullName: 'Juan Técnico',
          platformRole: null,
          isActive: true,
          sessionVersion: 1,
        }),
      );

      const mspOrg = await orgRepo.save(
        orgRepo.create({
          id: randomUUID(),
          name: 'MSP Alfa',
          slug: 'msp-alfa',
          type: OrganizationType.MSP,
          status: OrganizationStatus.ACTIVE,
        }),
      );

      await membershipRepo.save(
        membershipRepo.create({
          id: randomUUID(),
          userId: user.id,
          organizationId: mspOrg.id,
          role: Role.MSP_TECHNICIAN,
          isActive: true,
        }),
      );

      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: user.id,
        organizationId: null,
      });

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(200);

      expect(res.body.accessToken).toBeNull();
      expect(res.body.expiresIn).toBeNull();
      expect(res.body.tokenType).toBeNull();
      expect(res.body.requiresOrganizationSelection).toBe(true);
      expect(res.body.activeOrganization).toBeNull();
      expect(res.body.organizations).toHaveLength(1);
      expect(res.body.organizations[0].id).toBe(mspOrg.id);

      const newRawToken = extractCookieValue(
        res.headers['set-cookie'],
        'nexo_rt',
      );
      expect(newRawToken).toBeDefined();
      expect(newRawToken).not.toBe(rawToken);

      const oldTokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: refreshToken.id });
      expect(oldTokenInDb?.revokedAt).not.toBeNull();
    });

    it('caso sesión con organización activa: 200, rota token, reemite accessToken con claims de tenant y activeOrganization', async () => {
      const userRepo = dataSource.getRepository(User);
      const orgRepo = dataSource.getRepository(Organization);
      const membershipRepo = dataSource.getRepository(Membership);

      const user = await userRepo.save(
        userRepo.create({
          id: randomUUID(),
          email: 'admin@msp.test',
          passwordHash: 'dummy',
          fullName: 'Admin MSP',
          platformRole: null,
          isActive: true,
          sessionVersion: 2,
        }),
      );

      const mspOrg = await orgRepo.save(
        orgRepo.create({
          id: randomUUID(),
          name: 'MSP Central',
          slug: 'msp-central',
          type: OrganizationType.MSP,
          status: OrganizationStatus.ACTIVE,
        }),
      );

      await membershipRepo.save(
        membershipRepo.create({
          id: randomUUID(),
          userId: user.id,
          organizationId: mspOrg.id,
          role: Role.MSP_ADMIN,
          isActive: true,
        }),
      );

      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: user.id,
        organizationId: mspOrg.id,
      });

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(200);

      expect(res.body.tokenType).toBe('Bearer');
      expect(typeof res.body.accessToken).toBe('string');
      expect(res.body.expiresIn).toBe(900);
      expect(res.body.requiresOrganizationSelection).toBe(false);
      expect(res.body.activeOrganization).toEqual({
        id: mspOrg.id,
        name: mspOrg.name,
        slug: mspOrg.slug,
        type: OrganizationType.MSP,
        mspId: mspOrg.id,
        role: Role.MSP_ADMIN,
      });

      const payload = tokenService.verifyAccessToken(res.body.accessToken);
      expect(payload.sub).toBe(user.id);
      expect(payload.orgId).toBe(mspOrg.id);
      expect(payload.mspId).toBe(mspOrg.id);
      expect(payload.role).toBe(Role.MSP_ADMIN);
      expect(payload.platformRole).toBeNull();
      expect(payload.ver).toBe(user.sessionVersion);

      const oldTokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: refreshToken.id });
      expect(oldTokenInDb?.revokedAt).not.toBeNull();
    });
  });

  describe('Detección de reúso', () => {
    it('al reusar un token rotado responde 401, limpia cookie, revoca toda la familia y registra auth.refresh_reused', async () => {
      const userRepo = dataSource.getRepository(User);
      const orgRepo = dataSource.getRepository(Organization);
      const membershipRepo = dataSource.getRepository(Membership);

      const user = await userRepo.save(
        userRepo.create({
          id: randomUUID(),
          email: 'usuario@msp.test',
          passwordHash: 'dummy',
          fullName: 'Juan Reúso',
          platformRole: null,
          isActive: true,
          sessionVersion: 1,
        }),
      );

      const mspOrg = await orgRepo.save(
        orgRepo.create({
          id: randomUUID(),
          name: 'MSP Reúso',
          slug: 'msp-reuso',
          type: OrganizationType.MSP,
          status: OrganizationStatus.ACTIVE,
        }),
      );

      await membershipRepo.save(
        membershipRepo.create({
          id: randomUUID(),
          userId: user.id,
          organizationId: mspOrg.id,
          role: Role.MSP_ADMIN,
          isActive: true,
        }),
      );

      // Token 1 válido
      const { rawToken: token1, refreshToken: dbToken1 } =
        await createDbRefreshToken({
          userId: user.id,
          organizationId: mspOrg.id,
        });

      // Primer refresh con token1 (éxito)
      const res1 = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${token1}`])
        .expect(200);

      const token2 = extractCookieValue(res1.headers['set-cookie'], 'nexo_rt');
      expect(token2).toBeDefined();

      // Segundo refresh con token1 (reúso ilegal del token ya rotado)
      const resReuse = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${token1}`])
        .expect(401);

      expect(resReuse.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(resReuse);

      // Comprobar que TODA la familia quedó revocada (tanto token1 como token2)
      const familyTokens = await dataSource
        .getRepository(RefreshToken)
        .findBy({ familyId: dbToken1.familyId });
      expect(familyTokens).toHaveLength(2);
      for (const t of familyTokens) {
        expect(t.revokedAt).not.toBeNull();
      }

      // Comprobar registro de auditoría auth.refresh_reused
      const auditLogs = await dataSource
        .getRepository(AuditLog)
        .findBy({ action: 'auth.refresh_reused' });
      expect(auditLogs).toHaveLength(1);
      expect(auditLogs[0].entityType).toBe('RefreshToken');
      expect(auditLogs[0].entityId).toBe(dbToken1.id);
      expect(auditLogs[0].actorUserId).toBe(user.id);
      expect(auditLogs[0].metadata).toEqual({ familyId: dbToken1.familyId });

      // Verificar que el token nuevo (token2) de esa familia tampoco funciona (401)
      const resToken2 = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${token2}`])
        .expect(401);

      expect(resToken2.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(resToken2);
    });
  });

  describe('Token expirado', () => {
    it('responde 401, limpia cookie y revoca la familia', async () => {
      const userRepo = dataSource.getRepository(User);
      const user = await userRepo.save(
        userRepo.create({
          id: randomUUID(),
          email: 'expirado@test.com',
          passwordHash: 'dummy',
          fullName: 'Expirado',
          platformRole: null,
          isActive: true,
          sessionVersion: 1,
        }),
      );

      const pastDate = new Date(Date.now() - 1000 * 60);
      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: user.id,
        expiresAt: pastDate,
      });

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(401);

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
  });

  describe('Cookie ausente o token inexistente', () => {
    it('responde 401 si no se envía la cookie nexo_rt', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .expect(401);

      expect(res.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(res);
    });

    it('responde 401 y limpia cookie si el token no existe en DB', async () => {
      const fakeToken = randomBytes(32).toString('base64url');
      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${fakeToken}`])
        .expect(401);

      expect(res.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(res);
    });
  });

  describe('Usuario desactivado o eliminado tras el login', () => {
    it('responde 401, limpia cookie y revoca familia si el usuario fue desactivado', async () => {
      const userRepo = dataSource.getRepository(User);
      const user = await userRepo.save(
        userRepo.create({
          id: randomUUID(),
          email: 'desactivado@test.com',
          passwordHash: 'dummy',
          fullName: 'Desactivado',
          platformRole: null,
          isActive: false, // Inactivo
          sessionVersion: 1,
        }),
      );

      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: user.id,
      });

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(401);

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
  });

  describe('Organización suspendida o membresía revocada tras la selección', () => {
    it('responde 401, limpia cookie y revoca familia si la organización fue suspendida', async () => {
      const userRepo = dataSource.getRepository(User);
      const orgRepo = dataSource.getRepository(Organization);
      const membershipRepo = dataSource.getRepository(Membership);

      const user = await userRepo.save(
        userRepo.create({
          id: randomUUID(),
          email: 'org-suspendida@test.com',
          passwordHash: 'dummy',
          fullName: 'Usuario Org Suspendida',
          platformRole: null,
          isActive: true,
          sessionVersion: 1,
        }),
      );

      const org = await orgRepo.save(
        orgRepo.create({
          id: randomUUID(),
          name: 'MSP Suspendida',
          slug: 'msp-suspendida',
          type: OrganizationType.MSP,
          status: OrganizationStatus.SUSPENDED, // Suspendida
        }),
      );

      await membershipRepo.save(
        membershipRepo.create({
          id: randomUUID(),
          userId: user.id,
          organizationId: org.id,
          role: Role.MSP_ADMIN,
          isActive: true,
        }),
      );

      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: user.id,
        organizationId: org.id,
      });

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(401);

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

    it('responde 401, limpia cookie y revoca familia si la membresía fue revocada', async () => {
      const userRepo = dataSource.getRepository(User);
      const orgRepo = dataSource.getRepository(Organization);
      const membershipRepo = dataSource.getRepository(Membership);

      const user = await userRepo.save(
        userRepo.create({
          id: randomUUID(),
          email: 'membresia-revocada@test.com',
          passwordHash: 'dummy',
          fullName: 'Membresía Revocada',
          platformRole: null,
          isActive: true,
          sessionVersion: 1,
        }),
      );

      const org = await orgRepo.save(
        orgRepo.create({
          id: randomUUID(),
          name: 'MSP Valida',
          slug: 'msp-valida',
          type: OrganizationType.MSP,
          status: OrganizationStatus.ACTIVE,
        }),
      );

      await membershipRepo.save(
        membershipRepo.create({
          id: randomUUID(),
          userId: user.id,
          organizationId: org.id,
          role: Role.MSP_ADMIN,
          isActive: false, // Membresía inactiva / revocada
        }),
      );

      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: user.id,
        organizationId: org.id,
      });

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(401);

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
  });

  describe('Sesión pendiente sin organizaciones seleccionables', () => {
    it('responde 401, limpia cookie y revoca la familia en DB cuando el usuario normal en sesión pendiente no tiene organizaciones seleccionables', async () => {
      const userRepo = dataSource.getRepository(User);
      const user = await userRepo.save(
        userRepo.create({
          id: randomUUID(),
          email: 'sin-orgs-refresh@test.com',
          passwordHash: 'dummy',
          fullName: 'Sin Orgs Refresh',
          platformRole: null,
          isActive: true,
          sessionVersion: 1,
        }),
      );

      // Sesión pendiente (organizationId: null) sin ninguna membresía creada
      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: user.id,
        organizationId: null,
      });

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`])
        .expect(401);

      expect(res.body).toEqual({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
      expectClearedCookie(res);

      // Comprobar que la familia fue revocada en DB
      const tokenInDb = await dataSource
        .getRepository(RefreshToken)
        .findOneBy({ id: refreshToken.id });
      expect(tokenInDb?.revokedAt).not.toBeNull();

      // No debe existir token nuevo en la familia
      const familyTokens = await dataSource
        .getRepository(RefreshToken)
        .findBy({ familyId: refreshToken.familyId });
      expect(familyTokens).toHaveLength(1);
      expect(familyTokens[0].revokedAt).not.toBeNull();

      // No genera registros de auditoría espurios según specs/03-autenticacion-y-sesion.md
      const auditLogs = await dataSource
        .getRepository(AuditLog)
        .findBy({ actorUserId: user.id });
      expect(auditLogs).toHaveLength(0);
    });
  });

  describe('Manejo de errores no-401 (ej. 503 ServiceUnavailable)', () => {
    it('ante un 503 ServiceUnavailableException NO limpia la cookie nexo_rt', async () => {
      const authService = app.get(AuthService);
      const refreshSpy = vi.spyOn(authService, 'refresh').mockRejectedValueOnce(
        new ServiceUnavailableException({
          statusCode: 503,
          message: 'Servicio no disponible',
        }),
      );

      const fakeToken = randomBytes(32).toString('base64url');
      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${fakeToken}`])
        .expect(503);

      expect(res.body).toEqual({
        statusCode: 503,
        message: 'Servicio no disponible',
      });

      // La cookie NO debe limpiarse
      const cookies = res.headers['set-cookie'];
      if (cookies) {
        const cookieHeader = Array.isArray(cookies)
          ? cookies.join('; ')
          : String(cookies);
        expect(cookieHeader).not.toContain('nexo_rt=;');
      } else {
        expect(cookies).toBeUndefined();
      }

      refreshSpy.mockRestore();
    });
  });
});
