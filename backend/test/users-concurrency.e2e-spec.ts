import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { DataSource, IsNull, Not } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AuditLog } from '../src/database/entities/audit-log.entity.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../src/database/entities/enums.js';
import { Invitation } from '../src/database/entities/invitation.entity.js';
import { Membership } from '../src/database/entities/membership.entity.js';
import { Organization } from '../src/database/entities/organization.entity.js';
import { RefreshToken } from '../src/database/entities/refresh-token.entity.js';
import { User } from '../src/database/entities/user.entity.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import { CSRF_HEADERS } from './helpers/csrf.js';
import { truncateAll } from './helpers/test-db.js';

describe('Users & Invitations Endpoints (e2e) - Concurrencia', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let tokenService: TokenService;

  const defaultPassword = 'Password123!';
  let defaultPasswordHash: string;

  function http() {
    const server = app.getHttpServer();
    return {
      post: (urlPath: string) =>
        request(server).post(urlPath).set(CSRF_HEADERS),
      patch: (urlPath: string) =>
        request(server).patch(urlPath).set(CSRF_HEADERS),
      delete: (urlPath: string) =>
        request(server).delete(urlPath).set(CSRF_HEADERS),
    };
  }

  function extractCookies(
    setCookieHeader: string | string[] | undefined,
  ): string[] {
    if (Array.isArray(setCookieHeader)) {
      return setCookieHeader;
    }
    return setCookieHeader ? [setCookieHeader] : [];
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
    return repo.save(
      repo.create({
        id: randomUUID(),
        email: params.email ?? `user-${randomUUID()}@example.com`,
        fullName: params.fullName ?? 'Test Concurrency User',
        passwordHash: params.passwordHash ?? defaultPasswordHash,
        platformRole: params.platformRole ?? null,
        isActive: params.isActive ?? true,
        deletedAt: params.deletedAt ?? null,
        sessionVersion: params.sessionVersion ?? 0,
      }),
    );
  }

  async function createDbOrganization(params: {
    name?: string;
    slug?: string;
    type: OrganizationType;
    status?: OrganizationStatus;
    mspId?: string | null;
  }): Promise<Organization> {
    const repo = dataSource.getRepository(Organization);
    const id = randomUUID();
    return repo.save(
      repo.create({
        id,
        name: params.name ?? `Org ${id.slice(0, 8)}`,
        slug: params.slug ?? `slug-${id.slice(0, 8)}`,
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

  async function loginAndSelectOrg(params: {
    email: string;
    password: string;
    organizationId: string;
  }): Promise<{ accessToken: string; cookies: string[] }> {
    const loginRes = await http()
      .post('/api/auth/login')
      .send({ email: params.email, password: params.password })
      .expect(200);

    const loginCookies = extractCookies(loginRes.headers['set-cookie']);
    const selectRes = await http()
      .post('/api/auth/organizations/select')
      .set('Cookie', loginCookies)
      .send({ organizationId: params.organizationId })
      .expect(200);

    return {
      accessToken: selectRes.body.accessToken as string,
      cookies: extractCookies(selectRes.headers['set-cookie']),
    };
  }

  it('Caso 1: aceptación concurrente del mismo token (POST /api/invitations/accept) logra exactamente 1 éxito y el resto 404 con único User y Membership', async () => {
    const msp = await createDbOrganization({
      name: 'MSP Accept Concurrency',
      type: OrganizationType.MSP,
    });
    const mspAdmin = await createDbUser({ email: 'admin@msp-accept.com' });
    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });

    const adminToken = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    const invitedEmail = 'concurrent.accept@acme.com';
    const createRes = await http()
      .post('/api/invitations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: invitedEmail,
        role: Role.MSP_TECHNICIAN,
      })
      .expect(201);

    const invitationToken: string = createRes.body.invitationToken;

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        http().post('/api/invitations/accept').send({
          token: invitationToken,
          password: 'ClaveSegura!2026',
          fullName: 'Usuario Concurrente',
        }),
      ),
    );

    const statuses = responses.map((r) => r.status).sort((a, b) => a - b);
    expect(statuses).toEqual([200, 404, 404, 404, 404]);

    const users = await dataSource.getRepository(User).find({
      where: { email: invitedEmail },
    });
    expect(users).toHaveLength(1);

    const memberships = await dataSource.getRepository(Membership).find({
      where: { userId: users[0].id, organizationId: msp.id },
    });
    expect(memberships).toHaveLength(1);
    expect(memberships[0].role).toBe(Role.MSP_TECHNICIAN);

    const invitation = await dataSource
      .getRepository(Invitation)
      .findOneByOrFail({ id: createRes.body.id });
    expect(invitation.acceptedAt).not.toBeNull();
    expect(invitation.revokedAt).toBeNull();

    const acceptAudits = await dataSource.getRepository(AuditLog).find({
      where: { action: 'invitation.accepted', entityId: invitation.id },
    });
    expect(acceptAudits).toHaveLength(1);
  });

  it('Caso 2: creación concurrente de invitaciones para el mismo (organizationId, email) deja exactamente 1 PENDING y el resto revocadas sin errores 500', async () => {
    const msp = await createDbOrganization({
      name: 'MSP Create Concurrency',
      type: OrganizationType.MSP,
    });
    const mspAdmin = await createDbUser({ email: 'admin@msp-create.com' });
    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });

    const adminToken = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    const targetEmail = 'concurrent.invite@acme.com';
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        http()
          .post('/api/invitations')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            email: targetEmail,
            role: Role.MSP_TECHNICIAN,
          }),
      ),
    );

    expect(responses.every((r) => r.status === 201)).toBe(true);

    const invitationRepo = dataSource.getRepository(Invitation);
    const totalCount = await invitationRepo.countBy({
      organizationId: msp.id,
      email: targetEmail,
    });
    expect(totalCount).toBe(5);

    const pendingCount = await invitationRepo.countBy({
      organizationId: msp.id,
      email: targetEmail,
      acceptedAt: IsNull(),
      revokedAt: IsNull(),
    });
    expect(pendingCount).toBe(1);

    const revokedCount = await invitationRepo.countBy({
      organizationId: msp.id,
      email: targetEmail,
      revokedAt: Not(IsNull()),
    });
    expect(revokedCount).toBe(4);
  });

  it('Caso 3: aceptación concurrente de invitación vs. suspensión de organización mantiene estado consistente sin 500', async () => {
    const platformAdmin = await createDbUser({
      email: 'platform@nexoit.com',
      platformRole: Role.PLATFORM_ADMIN,
    });
    const msp = await createDbOrganization({
      name: 'MSP Race Suspend',
      type: OrganizationType.MSP,
    });
    const mspAdmin = await createDbUser({ email: 'admin@msp-race.com' });
    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });

    const adminToken = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });
    const platformToken = signAccessToken({
      user: platformAdmin,
      org: null,
      role: null,
    });

    const invitedEmail = 'race.suspend@acme.com';
    const createRes = await http()
      .post('/api/invitations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: invitedEmail,
        role: Role.MSP_TECHNICIAN,
      })
      .expect(201);

    const [acceptRes, suspendRes] = await Promise.all([
      http().post('/api/invitations/accept').send({
        token: createRes.body.invitationToken,
        password: 'ClaveSegura!2026',
        fullName: 'Race User',
      }),
      http()
        .post(`/api/organizations/${msp.id}/suspend`)
        .set('Authorization', `Bearer ${platformToken}`),
    ]);

    expect(suspendRes.status).toBe(200);
    expect([200, 404]).toContain(acceptRes.status);

    const org = await dataSource
      .getRepository(Organization)
      .findOneByOrFail({ id: msp.id });
    expect(org.status).toBe(OrganizationStatus.SUSPENDED);

    const createdUsers = await dataSource.getRepository(User).find({
      where: { email: invitedEmail },
    });
    const invitation = await dataSource
      .getRepository(Invitation)
      .findOneByOrFail({ id: createRes.body.id });

    if (acceptRes.status === 200) {
      expect(createdUsers).toHaveLength(1);
      const memberships = await dataSource.getRepository(Membership).find({
        where: { userId: createdUsers[0].id, organizationId: msp.id },
      });
      expect(memberships).toHaveLength(1);
      expect(invitation.acceptedAt).not.toBeNull();
    } else {
      expect(createdUsers).toHaveLength(0);
      expect(invitation.acceptedAt).toBeNull();
    }
  });

  it('Caso 4: cambio de contraseña y baja lógica concurrentes con POST /api/auth/refresh no producen 500 y no dejan refresh tokens activos', async () => {
    const msp = await createDbOrganization({
      name: 'MSP Session Race',
      type: OrganizationType.MSP,
    });

    // 4a. PATCH /api/users/me/password vs POST /api/auth/refresh
    const passwordUserInitial = 'ClaveInicial!2026';
    const passwordUserHash = await bcrypt.hash(passwordUserInitial, 12);
    const passwordUser = await createDbUser({
      email: 'pass.race@msp.com',
      passwordHash: passwordUserHash,
    });
    await createDbMembership({
      userId: passwordUser.id,
      organizationId: msp.id,
      role: Role.MSP_TECHNICIAN,
    });

    const passwordSession = await loginAndSelectOrg({
      email: 'pass.race@msp.com',
      password: passwordUserInitial,
      organizationId: msp.id,
    });

    const [pwRes, ...pwRefreshResponses] = await Promise.all([
      http()
        .patch('/api/users/me/password')
        .set('Authorization', `Bearer ${passwordSession.accessToken}`)
        .send({
          currentPassword: passwordUserInitial,
          newPassword: 'ClaveNueva!2026',
        }),
      ...Array.from({ length: 3 }, () =>
        http().post('/api/auth/refresh').set('Cookie', passwordSession.cookies),
      ),
    ]);

    expect(pwRes.status).toBe(200);
    for (const r of pwRefreshResponses) {
      expect([200, 401]).toContain(r.status);
    }

    const updatedPwUser = await dataSource
      .getRepository(User)
      .findOneByOrFail({ id: passwordUser.id });
    expect(updatedPwUser.sessionVersion).toBe(1);

    const activePwTokens = await dataSource
      .getRepository(RefreshToken)
      .countBy({ userId: passwordUser.id, revokedAt: IsNull() });
    expect(activePwTokens).toBe(0);

    // 4b. DELETE /api/users/:id vs POST /api/auth/refresh
    const mspAdmin = await createDbUser({ email: 'admin@msp-delete-race.com' });
    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });
    const adminToken = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    const deleteTargetPassword = 'ClaveTarget!2026';
    const deleteTargetHash = await bcrypt.hash(deleteTargetPassword, 12);
    const deleteTarget = await createDbUser({
      email: 'delete.race@msp.com',
      passwordHash: deleteTargetHash,
    });
    await createDbMembership({
      userId: deleteTarget.id,
      organizationId: msp.id,
      role: Role.MSP_TECHNICIAN,
    });

    const deleteSession = await loginAndSelectOrg({
      email: 'delete.race@msp.com',
      password: deleteTargetPassword,
      organizationId: msp.id,
    });

    const [delRes, ...delRefreshResponses] = await Promise.all([
      http()
        .delete(`/api/users/${deleteTarget.id}`)
        .set('Authorization', `Bearer ${adminToken}`),
      ...Array.from({ length: 3 }, () =>
        http().post('/api/auth/refresh').set('Cookie', deleteSession.cookies),
      ),
    ]);

    expect(delRes.status).toBe(204);
    for (const r of delRefreshResponses) {
      expect([200, 401]).toContain(r.status);
    }

    const deletedUser = await dataSource.getRepository(User).findOne({
      where: { id: deleteTarget.id },
      withDeleted: true,
    });
    expect(deletedUser?.isActive).toBe(false);
    expect(deletedUser?.deletedAt).not.toBeNull();
    expect(deletedUser?.sessionVersion).toBe(1);

    const activeDelTokens = await dataSource
      .getRepository(RefreshToken)
      .countBy({ userId: deleteTarget.id, revokedAt: IsNull() });
    expect(activeDelTokens).toBe(0);
  });

  it('Caso 5: degradación/desactivación concurrente de los últimos 2 MSP_ADMIN activos logra exactamente 1 éxito (200) y 1 rechazo (409)', async () => {
    const msp = await createDbOrganization({
      name: 'MSP Last Admin Race',
      type: OrganizationType.MSP,
    });

    const admin1 = await createDbUser({ email: 'admin1@msp-last.com' });
    const admin2 = await createDbUser({ email: 'admin2@msp-last.com' });

    await createDbMembership({
      userId: admin1.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });
    await createDbMembership({
      userId: admin2.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });

    const token1 = signAccessToken({
      user: admin1,
      org: msp,
      role: Role.MSP_ADMIN,
    });
    const token2 = signAccessToken({
      user: admin2,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    const [res1, res2] = await Promise.all([
      http()
        .patch(`/api/users/${admin2.id}/membership`)
        .set('Authorization', `Bearer ${token1}`)
        .send({ isActive: false }),
      http()
        .patch(`/api/users/${admin1.id}/membership`)
        .set('Authorization', `Bearer ${token2}`)
        .send({ role: Role.MSP_TECHNICIAN }),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const activeAdminCount = await dataSource
      .getRepository(Membership)
      .countBy({
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
        isActive: true,
      });
    expect(activeAdminCount).toBe(1);
  });
});
