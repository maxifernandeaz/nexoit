import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import { getStorageToken } from '@nestjs/throttler';
import bcrypt from 'bcrypt';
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

describe('Rate limiting y AuthThrottlerGuard (e2e)', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let throttlerStorage: { storage: Map<string, unknown> };

  const rawPassword = 'Password123!';
  let passwordHash: string;
  const origTrustProxy = process.env.TRUST_PROXY;
  const origThrottlingEnabled = process.env.THROTTLING_ENABLED;

  beforeAll(async () => {
    process.env.TRUST_PROXY = '1';
    process.env.THROTTLING_ENABLED = 'true';

    passwordHash = await bcrypt.hash(rawPassword, 10);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    dataSource = app.get(DataSource);
    throttlerStorage = app.get<{ storage: Map<string, unknown> }>(
      getStorageToken(),
    );
  });

  afterAll(async () => {
    if (origTrustProxy !== undefined) {
      process.env.TRUST_PROXY = origTrustProxy;
    } else {
      delete process.env.TRUST_PROXY;
    }

    if (origThrottlingEnabled !== undefined) {
      process.env.THROTTLING_ENABLED = origThrottlingEnabled;
    } else {
      delete process.env.THROTTLING_ENABLED;
    }

    if (app) {
      await app.close();
    }
  });

  beforeEach(async () => {
    process.env.THROTTLING_ENABLED = 'true';
    if (throttlerStorage?.storage?.clear) {
      throttlerStorage.storage.clear();
    }
    await truncateAll(dataSource);
  });

  async function createTestUser(email: string): Promise<User> {
    const userRepo = dataSource.getRepository(User);
    const orgRepo = dataSource.getRepository(Organization);
    const membershipRepo = dataSource.getRepository(Membership);

    const user = await userRepo.save(
      userRepo.create({
        id: randomUUID(),
        email,
        passwordHash,
        fullName: 'Usuario Prueba',
        isActive: true,
        sessionVersion: 1,
      }),
    );

    const org = await orgRepo.save(
      orgRepo.create({
        id: randomUUID(),
        name: 'Organizacion Test',
        slug: `org-${randomUUID().slice(0, 8)}`,
        type: OrganizationType.MSP,
        status: OrganizationStatus.ACTIVE,
      }),
    );

    await membershipRepo.save(
      membershipRepo.create({
        userId: user.id,
        organizationId: org.id,
        role: Role.MSP_TECHNICIAN,
      }),
    );

    return user;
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
        organizationId: params.organizationId ?? null,
        tokenHash,
        expiresAt: params.expiresAt ?? new Date(Date.now() + 7 * 86400 * 1000),
        revokedAt: params.revokedAt ?? null,
      }),
    );

    return { rawToken, refreshToken };
  }

  describe('Throttler loginEmail: límite de 5 peticiones por minuto por cuenta', () => {
    it('dispara 429 con contrato HTTP exacto y Retry-After a la 6ta petición del mismo email', async () => {
      await createTestUser('victima@msp.test');
      const ip = '198.51.100.10';

      for (let i = 1; i <= 5; i++) {
        const res = await request(app.getHttpServer())
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: 'victima@msp.test', password: 'WrongPassword!' });

        expect(res.status).toBe(401);
      }

      // La 6ta petición excede el límite de 5 para victima@msp.test
      const res6 = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ email: 'victima@msp.test', password: 'WrongPassword!' });

      expect(res6.status).toBe(429);
      expect(res6.body).toEqual({
        statusCode: 429,
        message: 'Demasiadas solicitudes',
      });
      expect(res6.headers['retry-after']).toBeDefined();
      const retryAfter = Number(res6.headers['retry-after']);
      expect(Number.isInteger(retryAfter)).toBe(true);
      expect(retryAfter).toBeGreaterThanOrEqual(1);
    });

    it('rotar IP no evade el límite de loginEmail para la misma cuenta', async () => {
      await createTestUser('rotar-ip@msp.test');

      // 5 peticiones desde IPs distintas con el mismo email
      for (let i = 1; i <= 5; i++) {
        const ip = `198.51.100.${10 + i}`;
        const res = await request(app.getHttpServer())
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: 'rotar-ip@msp.test', password: 'WrongPassword!' });

        expect(res.status).toBe(401);
      }

      // 6ta petición desde una IP completamente nueva
      const resBlocked = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', '203.0.113.99')
        .send({ email: 'rotar-ip@msp.test', password: 'WrongPassword!' });

      expect(resBlocked.status).toBe(429);
      expect(resBlocked.body).toEqual({
        statusCode: 429,
        message: 'Demasiadas solicitudes',
      });
      expect(resBlocked.headers['retry-after']).toBeDefined();
      const retryAfterBlocked = Number(resBlocked.headers['retry-after']);
      expect(Number.isInteger(retryAfterBlocked)).toBe(true);
      expect(retryAfterBlocked).toBeGreaterThanOrEqual(1);
    });

    it('aislamiento entre cuentas: bloquear una cuenta no bloquea a otra cuenta diferente', async () => {
      await createTestUser('usuario-a@msp.test');
      await createTestUser('usuario-b@msp.test');
      const ip = '198.51.100.25';

      // Agotar límite para usuario A
      for (let i = 1; i <= 5; i++) {
        await request(app.getHttpServer())
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: 'usuario-a@msp.test', password: 'WrongPassword!' });
      }

      // Usuario A está bloqueado
      const resA = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ email: 'usuario-a@msp.test', password: 'WrongPassword!' });
      expect(resA.status).toBe(429);

      // Usuario B desde otra IP (para no tocar el límite de loginIp) NO está bloqueado
      const resB = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', '198.51.100.26')
        .send({ email: 'usuario-b@msp.test', password: 'WrongPassword!' });
      expect(resB.status).toBe(401); // Credenciales inválidas, no 429
    });
  });

  describe('Throttler loginIp: límite de 20 peticiones por minuto por IP', () => {
    it(
      'dispara 429 a la petición 21 desde la misma IP aunque se alternen emails distintos',
      async () => {
        const ip = '198.51.100.50';

        for (let i = 1; i <= 20; i++) {
          const res = await request(app.getHttpServer())
            .post('/api/auth/login')
            .set('X-Forwarded-For', ip)
            .send({
              email: `alternado-${i}@msp.test`,
              password: 'WrongPassword!',
            });

          expect(res.status).toBe(401);
        }

        // La petición 21 desde la misma IP excede loginIp
        const res21 = await request(app.getHttpServer())
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({
            email: 'alternado-21@msp.test',
            password: 'WrongPassword!',
          });

        expect(res21.status).toBe(429);
        expect(res21.body).toEqual({
          statusCode: 429,
          message: 'Demasiadas solicitudes',
        });
        expect(res21.headers['retry-after']).toBeDefined();
        const retryAfter21 = Number(res21.headers['retry-after']);
        expect(Number.isInteger(retryAfter21)).toBe(true);
        expect(retryAfter21).toBeGreaterThanOrEqual(1);

        // Desde otra IP, alternado-21 NO está bloqueado
        const resOtherIp = await request(app.getHttpServer())
          .post('/api/auth/login')
          .set('X-Forwarded-For', '198.51.100.51')
          .send({
            email: 'alternado-21@msp.test',
            password: 'WrongPassword!',
          });
        expect(resOtherIp.status).toBe(401);
      },
      25000,
    );
  });

  describe('Throttler refresh: límite de 30 peticiones por minuto por IP', () => {
    it('dispara 429 a la petición 31 en POST /api/auth/refresh', async () => {
      const ip = '198.51.100.70';

      for (let i = 1; i <= 30; i++) {
        const res = await request(app.getHttpServer())
          .post('/api/auth/refresh')
          .set('X-Forwarded-For', ip);

        // Sin cookie responde 401 (o 403 por CSRF)
        expect([401, 403]).toContain(res.status);
      }

      // La petición 31 debe disparar 429
      const res31 = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('X-Forwarded-For', ip);

      expect(res31.status).toBe(429);
      expect(res31.body).toEqual({
        statusCode: 429,
        message: 'Demasiadas solicitudes',
      });
      expect(res31.headers['retry-after']).toBeDefined();
      const retryAfter31 = Number(res31.headers['retry-after']);
      expect(Number.isInteger(retryAfter31)).toBe(true);
      expect(retryAfter31).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Orden efectivo de ejecución y ausencia de efectos secundarios ante 429', () => {
    it('el 429 se dispara ANTES de CsrfGuard y SessionCookieGuard, y NO tiene efectos secundarios en cookie ni BD', async () => {
      const user = await createTestUser('side-effect@msp.test');
      const { rawToken, refreshToken } = await createDbRefreshToken({
        userId: user.id,
      });

      const ip = '198.51.100.80';

      // Agotar las 30 peticiones de refresh desde esa IP
      for (let i = 1; i <= 30; i++) {
        await request(app.getHttpServer())
          .post('/api/auth/refresh')
          .set('X-Forwarded-For', ip);
      }

      // Contar logs de auditoría antes del 429
      const auditRepo = dataSource.getRepository(AuditLog);
      const auditCountBefore = await auditRepo.count();

      // Petición 31: trae cookie válida PERO trae Origin NO permitido y sin cabecera CSRF.
      // Si CsrfGuard corriera antes, respondería 403.
      // Al correr AuthThrottlerGuard PRIMERO, debe responder 429.
      const res429 = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('X-Forwarded-For', ip)
        .set('Origin', 'https://malicious-site.com')
        .set('Cookie', `nexo_rt=${rawToken}`);

      expect(res429.status).toBe(429);
      expect(res429.body).toEqual({
        statusCode: 429,
        message: 'Demasiadas solicitudes',
      });

      // Ausencia de efectos secundarios:
      // 1. NO debe enviar Set-Cookie para limpiar la cookie nexo_rt
      expect(res429.headers['set-cookie']).toBeUndefined();

      // 2. El refresh token en base de datos NO debe haber sido revocado ni modificado
      const tokenRepo = dataSource.getRepository(RefreshToken);
      const tokenInDb = await tokenRepo.findOneBy({ id: refreshToken.id });
      expect(tokenInDb).not.toBeNull();
      expect(tokenInDb?.revokedAt).toBeNull();

      // 3. NO debe haber registrado ningún audit log
      const auditCountAfter = await auditRepo.count();
      expect(auditCountAfter).toBe(auditCountBefore);
    });
  });

  describe('Desactivación con THROTTLING_ENABLED=false', () => {
    it('cuando THROTTLING_ENABLED=false no se dispara 429 al superar los límites', async () => {
      process.env.THROTTLING_ENABLED = 'false';
      await createTestUser('bypass@msp.test');
      const ip = '198.51.100.90';

      // Enviar 7 peticiones (superando el límite de 5)
      for (let i = 1; i <= 7; i++) {
        const res = await request(app.getHttpServer())
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: 'bypass@msp.test', password: 'WrongPassword!' });

        expect(res.status).toBe(401);
      }
    });
  });
});
