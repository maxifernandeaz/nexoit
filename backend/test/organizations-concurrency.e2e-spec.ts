import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource, IsNull } from 'typeorm';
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
import { RefreshToken } from '../src/database/entities/refresh-token.entity.js';
import { User } from '../src/database/entities/user.entity.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import { CSRF_HEADERS } from './helpers/csrf.js';
import { truncateAll } from './helpers/test-db.js';

describe('Organizations Endpoints (e2e) - Concurrencia', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let tokenService: TokenService;

  const defaultPassword = 'Password123!';
  let defaultPasswordHash: string;

  function http() {
    const server = app.getHttpServer();
    return {
      get: (urlPath: string) => request(server).get(urlPath).set(CSRF_HEADERS),
      post: (urlPath: string) =>
        request(server).post(urlPath).set(CSRF_HEADERS),
      delete: (urlPath: string) =>
        request(server).delete(urlPath).set(CSRF_HEADERS),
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
      passwordHash?: string;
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
        fullName: params.fullName ?? 'Test Concurrency User',
        passwordHash: params.passwordHash ?? defaultPasswordHash,
        platformRole: params.platformRole ?? null,
        isActive: params.isActive ?? true,
        deletedAt: params.deletedAt ?? null,
        sessionVersion: params.sessionVersion ?? 1,
      }),
    );
  }

  async function createDbOrganization(params: {
    name?: string;
    slug?: string;
    type: OrganizationType;
    status?: OrganizationStatus;
    mspId?: string | null;
    deletedAt?: Date | null;
  }): Promise<Organization> {
    const repo = dataSource.getRepository(Organization);
    const id = randomUUID();
    return await repo.save(
      repo.create({
        id,
        name: params.name ?? `Org ${id.slice(0, 8)}`,
        slug: params.slug ?? `slug-${id.slice(0, 8)}`,
        type: params.type,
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

  function generateBearerToken(params: {
    userId: string;
    orgId: string | null;
    mspId: string | null;
    role: Role | null;
    platformRole: Role | null;
    sessionVersion?: number;
  }): string {
    return tokenService.generateAccessToken({
      userId: params.userId,
      orgId: params.orgId,
      mspId: params.mspId,
      role: params.role,
      platformRole: params.platformRole,
      sessionVersion: params.sessionVersion ?? 1,
    });
  }

  it('Caso 1: dos POST /api/organizations/:id/suspend simultáneos dejan estado SUSPENDED, un único organization.suspended y ninguna sesión activa del ámbito', async () => {
    const platformAdmin = await createDbUser({
      platformRole: Role.PLATFORM_ADMIN,
    });
    const msp = await createDbOrganization({
      name: 'MSP Concurrent Suspend',
      slug: `msp-suspend-${randomUUID().slice(0, 8)}`,
      type: OrganizationType.MSP,
    });
    const client = await createDbOrganization({
      name: 'Client Concurrent Suspend',
      slug: `client-suspend-${randomUUID().slice(0, 8)}`,
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });

    const mspMember = await createDbUser();
    await createDbMembership({
      userId: mspMember.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });
    await createDbRefreshToken({
      userId: mspMember.id,
      organizationId: msp.id,
    });
    await createDbRefreshToken({
      userId: mspMember.id,
      organizationId: client.id,
    });
    await createDbRefreshToken({
      userId: mspMember.id,
      organizationId: null,
    });

    const platformToken = generateBearerToken({
      userId: platformAdmin.id,
      orgId: null,
      mspId: null,
      role: null,
      platformRole: Role.PLATFORM_ADMIN,
    });

    const [res1, res2] = await Promise.all([
      http()
        .post(`/api/organizations/${msp.id}/suspend`)
        .set('Authorization', `Bearer ${platformToken}`),
      http()
        .post(`/api/organizations/${msp.id}/suspend`)
        .set('Authorization', `Bearer ${platformToken}`),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(res1.body.status).toBe(OrganizationStatus.SUSPENDED);
    expect(res2.body.status).toBe(OrganizationStatus.SUSPENDED);

    const updatedMsp = await dataSource
      .getRepository(Organization)
      .findOneBy({ id: msp.id });
    expect(updatedMsp?.status).toBe(OrganizationStatus.SUSPENDED);

    const auditLogs = await dataSource.getRepository(AuditLog).findBy({
      action: 'organization.suspended',
      entityId: msp.id,
    });
    expect(auditLogs).toHaveLength(1);

    const activeTokensCount = await dataSource
      .getRepository(RefreshToken)
      .countBy({ userId: mspMember.id, revokedAt: IsNull() });
    expect(activeTokensCount).toBe(0);
  });

  it('Caso 2: select hacia una CLIENT concurrente con suspend de esa CLIENT no deja tokens activos de la CLIENT ni access token utilizable', async () => {
    const msp = await createDbOrganization({
      name: 'MSP Select Race',
      slug: `msp-select-${randomUUID().slice(0, 8)}`,
      type: OrganizationType.MSP,
    });
    const client = await createDbOrganization({
      name: 'Client Select Race',
      slug: `client-select-${randomUUID().slice(0, 8)}`,
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });

    const mspAdmin = await createDbUser();
    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });

    const clientUser = await createDbUser();
    await createDbMembership({
      userId: clientUser.id,
      organizationId: client.id,
      role: Role.CLIENT_USER,
    });

    const { rawToken: pendingToken } = await createDbRefreshToken({
      userId: clientUser.id,
      organizationId: null,
    });

    const mspAdminToken = generateBearerToken({
      userId: mspAdmin.id,
      orgId: msp.id,
      mspId: msp.id,
      role: Role.MSP_ADMIN,
      platformRole: null,
    });

    const [selectRes, suspendRes] = await Promise.all([
      http()
        .post('/api/auth/organizations/select')
        .set('Cookie', [`nexo_rt=${pendingToken}`])
        .send({ organizationId: client.id }),
      http()
        .post(`/api/organizations/${client.id}/suspend`)
        .set('Authorization', `Bearer ${mspAdminToken}`),
    ]);

    expect(suspendRes.status).toBe(200);
    expect([200, 401]).toContain(selectRes.status);

    const activeClientTokens = await dataSource
      .getRepository(RefreshToken)
      .countBy({ organizationId: client.id, revokedAt: IsNull() });
    expect(activeClientTokens).toBe(0);

    if (selectRes.status === 200) {
      const issuedAccessToken = String(selectRes.body.accessToken);
      const meRes = await http()
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${issuedAccessToken}`);
      expect(meRes.status).toBe(401);
    }
  });

  it('Caso 3: refresh de sesión CLIENT concurrente con suspend de su MSP no deja ningún token activo de la familia', async () => {
    const platformAdmin = await createDbUser({
      platformRole: Role.PLATFORM_ADMIN,
    });
    const msp = await createDbOrganization({
      name: 'MSP Refresh Race',
      slug: `msp-refresh-${randomUUID().slice(0, 8)}`,
      type: OrganizationType.MSP,
    });
    const client = await createDbOrganization({
      name: 'Client Refresh Race',
      slug: `client-refresh-${randomUUID().slice(0, 8)}`,
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });

    const clientUser = await createDbUser();
    await createDbMembership({
      userId: clientUser.id,
      organizationId: client.id,
      role: Role.CLIENT_USER,
    });

    const { rawToken, refreshToken } = await createDbRefreshToken({
      userId: clientUser.id,
      organizationId: client.id,
    });

    const platformToken = generateBearerToken({
      userId: platformAdmin.id,
      orgId: null,
      mspId: null,
      role: null,
      platformRole: Role.PLATFORM_ADMIN,
    });

    const [refreshRes, suspendRes] = await Promise.all([
      http()
        .post('/api/auth/refresh')
        .set('Cookie', [`nexo_rt=${rawToken}`]),
      http()
        .post(`/api/organizations/${msp.id}/suspend`)
        .set('Authorization', `Bearer ${platformToken}`),
    ]);

    expect(suspendRes.status).toBe(200);
    expect([200, 401]).toContain(refreshRes.status);

    const activeFamilyTokens = await dataSource
      .getRepository(RefreshToken)
      .countBy({ familyId: refreshToken.familyId, revokedAt: IsNull() });
    expect(activeFamilyTokens).toBe(0);
  });

  it('Caso 4: login de usuario cuya única organización es la MSP suspendida concurrente con suspend no deja familia pendiente activa', async () => {
    const platformAdmin = await createDbUser({
      platformRole: Role.PLATFORM_ADMIN,
    });
    const msp = await createDbOrganization({
      name: 'MSP Login Race',
      slug: `msp-login-${randomUUID().slice(0, 8)}`,
      type: OrganizationType.MSP,
    });

    const userEmail = `login-race-${randomUUID()}@example.com`;
    const mspUser = await createDbUser({
      email: userEmail,
      passwordHash: defaultPasswordHash,
    });
    await createDbMembership({
      userId: mspUser.id,
      organizationId: msp.id,
      role: Role.MSP_TECHNICIAN,
    });

    const platformToken = generateBearerToken({
      userId: platformAdmin.id,
      orgId: null,
      mspId: null,
      role: null,
      platformRole: Role.PLATFORM_ADMIN,
    });

    const [loginRes, suspendRes] = await Promise.all([
      http()
        .post('/api/auth/login')
        .send({ email: userEmail, password: defaultPassword }),
      http()
        .post(`/api/organizations/${msp.id}/suspend`)
        .set('Authorization', `Bearer ${platformToken}`),
    ]);

    expect(suspendRes.status).toBe(200);
    expect([200, 401]).toContain(loginRes.status);

    const activePendingTokens = await dataSource
      .getRepository(RefreshToken)
      .countBy({
        userId: mspUser.id,
        organizationId: IsNull(),
        revokedAt: IsNull(),
      });
    expect(activePendingTokens).toBe(0);
  });

  it('Caso 5: creación de CLIENT concurrente con suspend de su MSP responde 201 (alcanzada por la suspensión) o 401, nunca creada tras el commit de la suspensión', async () => {
    const platformAdmin = await createDbUser({
      platformRole: Role.PLATFORM_ADMIN,
    });
    const msp = await createDbOrganization({
      name: 'MSP Create Client Race',
      slug: `msp-create-client-${randomUUID().slice(0, 8)}`,
      type: OrganizationType.MSP,
    });
    const mspAdmin = await createDbUser();
    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });

    const platformToken = generateBearerToken({
      userId: platformAdmin.id,
      orgId: null,
      mspId: null,
      role: null,
      platformRole: Role.PLATFORM_ADMIN,
    });
    const mspAdminToken = generateBearerToken({
      userId: mspAdmin.id,
      orgId: msp.id,
      mspId: msp.id,
      role: Role.MSP_ADMIN,
      platformRole: null,
    });

    const clientSlug = `client-race-${randomUUID().slice(0, 8)}`;

    const [createRes, suspendRes] = await Promise.all([
      http()
        .post('/api/organizations')
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .send({ name: 'Client Race', slug: clientSlug }),
      http()
        .post(`/api/organizations/${msp.id}/suspend`)
        .set('Authorization', `Bearer ${platformToken}`),
    ]);

    expect(suspendRes.status).toBe(200);
    expect([201, 401]).toContain(createRes.status);

    const createdClient = await dataSource
      .getRepository(Organization)
      .findOneBy({ slug: clientSlug });

    const suspendAudit = await dataSource.getRepository(AuditLog).findOneBy({
      action: 'organization.suspended',
      entityId: msp.id,
    });
    expect(suspendAudit).not.toBeNull();

    if (createRes.status === 201) {
      expect(createdClient).not.toBeNull();
      expect(suspendAudit?.metadata).toMatchObject({ affectedClients: 1 });
    } else {
      expect(createdClient).toBeNull();
      expect(suspendAudit?.metadata).toMatchObject({ affectedClients: 0 });
    }
  });

  it('Caso 6: baja lógica (DELETE) de MSP concurrente con creación de CLIENT deja un único ganador coherente', async () => {
    const platformAdmin = await createDbUser({
      platformRole: Role.PLATFORM_ADMIN,
    });
    const msp = await createDbOrganization({
      name: 'MSP Delete Race',
      slug: `msp-delete-${randomUUID().slice(0, 8)}`,
      type: OrganizationType.MSP,
    });
    const mspAdmin = await createDbUser();
    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });

    const platformToken = generateBearerToken({
      userId: platformAdmin.id,
      orgId: null,
      mspId: null,
      role: null,
      platformRole: Role.PLATFORM_ADMIN,
    });
    const mspAdminToken = generateBearerToken({
      userId: mspAdmin.id,
      orgId: msp.id,
      mspId: msp.id,
      role: Role.MSP_ADMIN,
      platformRole: null,
    });

    // Para permitir DELETE si gana antes que POST, quitamos la membership activa?
    // No: el MSP_ADMIN necesita membership activa para poder crear CLIENT; si gana DELETE antes,
    // DELETE fallaría con 409 por membership activa a menos que...
    // Nota: verificamos ambos resultados posibles de concurrencia entre DELETE (204/409) y POST (201/401).
    const clientSlug = `client-del-race-${randomUUID().slice(0, 8)}`;

    const [createRes, deleteRes] = await Promise.all([
      http()
        .post('/api/organizations')
        .set('Authorization', `Bearer ${mspAdminToken}`)
        .send({ name: 'Client Delete Race', slug: clientSlug }),
      http()
        .delete(`/api/organizations/${msp.id}`)
        .set('Authorization', `Bearer ${platformToken}`),
    ]);

    expect([201, 401]).toContain(createRes.status);
    expect([204, 409]).toContain(deleteRes.status);
    expect(!(createRes.status === 201 && deleteRes.status === 204)).toBe(true);

    const mspAfter = await dataSource
      .getRepository(Organization)
      .findOne({ where: { id: msp.id }, withDeleted: true });
    const clientAfter = await dataSource
      .getRepository(Organization)
      .findOneBy({ slug: clientSlug });

    if (deleteRes.status === 204) {
      expect(mspAfter?.deletedAt).not.toBeNull();
      expect(createRes.status).toBe(401);
      expect(clientAfter).toBeNull();
    } else {
      expect(mspAfter?.deletedAt).toBeNull();
      expect(deleteRes.status).toBe(409);
    }
  });

  it('Caso 7: dos POST /api/organizations simultáneos con el mismo slug producen exactamente un 201 y un 409', async () => {
    const platformAdmin = await createDbUser({
      platformRole: Role.PLATFORM_ADMIN,
    });
    const platformToken = generateBearerToken({
      userId: platformAdmin.id,
      orgId: null,
      mspId: null,
      role: null,
      platformRole: Role.PLATFORM_ADMIN,
    });

    const sharedSlug = `same-slug-${randomUUID().slice(0, 8)}`;

    const [res1, res2] = await Promise.all([
      http()
        .post('/api/organizations')
        .set('Authorization', `Bearer ${platformToken}`)
        .send({ name: 'Org Uno', slug: sharedSlug }),
      http()
        .post('/api/organizations')
        .set('Authorization', `Bearer ${platformToken}`)
        .send({ name: 'Org Dos', slug: sharedSlug }),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const res409 = res1.status === 409 ? res1 : res2;
    expect(res409.body).toEqual({
      statusCode: 409,
      message: 'El slug ya está en uso',
    });

    const orgsCount = await dataSource
      .getRepository(Organization)
      .countBy({ slug: sharedSlug });
    expect(orgsCount).toBe(1);

    const createdAudits = await dataSource
      .getRepository(AuditLog)
      .findBy({ action: 'organization.created' });
    expect(createdAudits).toHaveLength(1);
  });
});
