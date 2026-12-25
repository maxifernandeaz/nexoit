import { createHash, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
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
import { Membership } from '../src/database/entities/membership.entity.js';
import { Organization } from '../src/database/entities/organization.entity.js';
import { RefreshToken } from '../src/database/entities/refresh-token.entity.js';
import { User } from '../src/database/entities/user.entity.js';
import { truncateAll } from './helpers/test-db.js';

describe('POST /api/auth/login (e2e)', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;

  const rawPassword = 'Password123!';
  let passwordHash: string;

  beforeAll(async () => {
    passwordHash = await bcrypt.hash(rawPassword, 10);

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

  it('login exitoso de usuario normal con organizaciones (200, accessToken: null, cookie nexo_rt con atributos correctos)', async () => {
    const userRepo = dataSource.getRepository(User);
    const orgRepo = dataSource.getRepository(Organization);
    const membershipRepo = dataSource.getRepository(Membership);

    const user = await userRepo.save(
      userRepo.create({
        id: randomUUID(),
        email: 'tecnico@msp.test',
        passwordHash,
        fullName: 'Juan Técnico',
        platformRole: null,
        isActive: true,
        sessionVersion: 1,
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
        role: Role.MSP_TECHNICIAN,
        isActive: true,
      }),
    );

    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: '  Tecnico@MSP.Test  ', // Prueba normalización trim y toLowerCase
        password: rawPassword,
      })
      .expect(200);

    // Verificaciones del cuerpo
    expect(res.body.accessToken).toBeNull();
    expect(res.body.expiresIn).toBeNull();
    expect(res.body.tokenType).toBeNull();
    expect(res.body.requiresOrganizationSelection).toBe(true);
    expect(res.body.activeOrganization).toBeNull();
    expect(res.body.user).toEqual({
      id: user.id,
      email: 'tecnico@msp.test',
      fullName: 'Juan Técnico',
      platformRole: null,
    });
    expect(res.body.organizations).toHaveLength(1);
    expect(res.body.organizations[0]).toEqual({
      id: mspOrg.id,
      name: 'MSP Central',
      slug: 'msp-central',
      type: OrganizationType.MSP,
      mspId: mspOrg.id,
      role: Role.MSP_TECHNICIAN,
    });

    // Verificaciones de la cookie nexo_rt
    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();
    const cookieHeader = Array.isArray(cookies)
      ? cookies.join('; ')
      : String(cookies);
    expect(cookieHeader).toContain('nexo_rt=');
    expect(cookieHeader.toLowerCase()).toContain('httponly');
    expect(cookieHeader.toLowerCase()).toContain('path=/api/auth');
    expect(cookieHeader.toLowerCase()).toContain('samesite=lax');
    expect(cookieHeader).not.toContain('Secure'); // No production

    // Verificación en base de datos: RefreshToken creado
    const refreshTokens = await dataSource.getRepository(RefreshToken).find();
    expect(refreshTokens).toHaveLength(1);
    expect(refreshTokens[0].userId).toBe(user.id);
    expect(refreshTokens[0].organizationId).toBeNull();
    expect(refreshTokens[0].revokedAt).toBeNull();

    // Verificación de auditoría: auth.login_succeeded
    const auditLogs = await dataSource.query(
      `SELECT * FROM audit_logs WHERE action = 'auth.login_succeeded'`,
    );
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].entity_id).toBe(user.id);
    expect(auditLogs[0].metadata).toEqual({ platform: false });
  });

  it('login de PLATFORM_ADMIN (200, accessToken válido, organizations: [])', async () => {
    const userRepo = dataSource.getRepository(User);

    const admin = await userRepo.save(
      userRepo.create({
        id: randomUUID(),
        email: 'admin@nexoit.test',
        passwordHash,
        fullName: 'Admin Global',
        platformRole: Role.PLATFORM_ADMIN,
        isActive: true,
        sessionVersion: 2,
      }),
    );

    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'admin@nexoit.test',
        password: rawPassword,
      })
      .expect(200);

    expect(typeof res.body.accessToken).toBe('string');
    expect(res.body.expiresIn).toBe(900);
    expect(res.body.tokenType).toBe('Bearer');
    expect(res.body.requiresOrganizationSelection).toBe(false);
    expect(res.body.activeOrganization).toBeNull();
    expect(res.body.organizations).toEqual([]);
    expect(res.body.user).toEqual({
      id: admin.id,
      email: 'admin@nexoit.test',
      fullName: 'Admin Global',
      platformRole: Role.PLATFORM_ADMIN,
    });

    // Cookie emitida
    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();
    const cookieHeader = Array.isArray(cookies)
      ? cookies.join('; ')
      : String(cookies);
    expect(cookieHeader).toContain('nexo_rt=');

    // Auditoría
    const auditLogs = await dataSource.query(
      `SELECT * FROM audit_logs WHERE action = 'auth.login_succeeded'`,
    );
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].entity_id).toBe(admin.id);
    expect(auditLogs[0].metadata).toEqual({ platform: true });
  });

  it('usuario normal sin organizaciones (401 genérico, sin cookie ni fila en refresh_tokens, auditoría interna reason: no_selectable_organizations)', async () => {
    const userRepo = dataSource.getRepository(User);

    const user = await userRepo.save(
      userRepo.create({
        id: randomUUID(),
        email: 'solitario@example.test',
        passwordHash,
        fullName: 'Usuario Solitario',
        platformRole: null,
        isActive: true,
        sessionVersion: 1,
      }),
    );

    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'solitario@example.test',
        password: rawPassword,
      })
      .expect(401);

    expect(res.body).toEqual({
      statusCode: 401,
      message: 'Credenciales inválidas',
    });

    // Sin cookie
    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeUndefined();

    // Sin fila en refresh_tokens
    const tokensCount = await dataSource.getRepository(RefreshToken).count();
    expect(tokensCount).toBe(0);

    // Auditoría interna con reason: 'no_selectable_organizations'
    const emailHash = createHash('sha256')
      .update('solitario@example.test')
      .digest('hex');
    const auditLogs = await dataSource.query(
      `SELECT * FROM audit_logs WHERE action = 'auth.login_failed'`,
    );
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].entity_id).toBe(user.id);
    expect(auditLogs[0].metadata).toEqual({
      reason: 'no_selectable_organizations',
      emailHash,
    });
  });

  it('email inexistente y contraseña incorrecta responden exactamente el mismo 401 genérico', async () => {
    const userRepo = dataSource.getRepository(User);

    const user = await userRepo.save(
      userRepo.create({
        id: randomUUID(),
        email: 'existente@example.test',
        passwordHash,
        fullName: 'Usuario Existente',
        platformRole: null,
        isActive: true,
        sessionVersion: 1,
      }),
    );

    // 1. Email inexistente
    const resInexistente = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'noexiste@example.test',
        password: rawPassword,
      })
      .expect(401);

    expect(resInexistente.body).toEqual({
      statusCode: 401,
      message: 'Credenciales inválidas',
    });
    expect(resInexistente.headers['set-cookie']).toBeUndefined();

    // 2. Contraseña incorrecta
    const resPassErronea = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'existente@example.test',
        password: 'PasswordIncorrecto!',
      })
      .expect(401);

    expect(resPassErronea.body).toEqual({
      statusCode: 401,
      message: 'Credenciales inválidas',
    });
    expect(resPassErronea.headers['set-cookie']).toBeUndefined();

    // Auditoría: dos fallos con reason: 'invalid_credentials'
    const auditLogs = await dataSource.query(
      `SELECT * FROM audit_logs WHERE action = 'auth.login_failed' ORDER BY created_at ASC`,
    );
    expect(auditLogs).toHaveLength(2);
    expect(auditLogs[0].entity_id).toBeNull(); // no existe
    expect(auditLogs[0].metadata.reason).toBe('invalid_credentials');
    expect(auditLogs[1].entity_id).toBe(user.id); // contraseña errónea
    expect(auditLogs[1].metadata.reason).toBe('invalid_credentials');
  });

  it('usuario inactivo responde 401 genérico', async () => {
    const userRepo = dataSource.getRepository(User);

    const inactiveUser = await userRepo.save(
      userRepo.create({
        id: randomUUID(),
        email: 'inactivo@example.test',
        passwordHash,
        fullName: 'Usuario Inactivo',
        platformRole: null,
        isActive: false,
        sessionVersion: 1,
      }),
    );

    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'inactivo@example.test',
        password: rawPassword,
      })
      .expect(401);

    expect(res.body).toEqual({
      statusCode: 401,
      message: 'Credenciales inválidas',
    });
    expect(res.headers['set-cookie']).toBeUndefined();

    const auditLogs = await dataSource.query(
      `SELECT * FROM audit_logs WHERE action = 'auth.login_failed'`,
    );
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].entity_id).toBe(inactiveUser.id);
    expect(auditLogs[0].metadata.reason).toBe('invalid_credentials');
  });

  it('contraseña mayor a 72 bytes UTF-8 responde 401 genérico y audita sin ejecutar bcrypt', async () => {
    const longPassword = 'x'.repeat(73); // 73 bytes UTF-8

    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'cualquiera@example.test',
        password: longPassword,
      })
      .expect(401);

    expect(res.body).toEqual({
      statusCode: 401,
      message: 'Credenciales inválidas',
    });
    expect(res.headers['set-cookie']).toBeUndefined();

    const emailHash = createHash('sha256')
      .update('cualquiera@example.test')
      .digest('hex');

    const auditLogs = await dataSource.query(
      `SELECT * FROM audit_logs WHERE action = 'auth.login_failed'`,
    );
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].entity_id).toBeNull();
    expect(auditLogs[0].metadata).toEqual({
      reason: 'invalid_credentials',
      emailHash,
    });
  });

  it('rechaza con 400 si el DTO contiene campos no declarados (forbidNonWhitelisted)', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'user@example.test',
        password: rawPassword,
        extraProperty: 'not_allowed',
      })
      .expect(400);

    expect(res.body.statusCode).toBe(400);
  });
});
