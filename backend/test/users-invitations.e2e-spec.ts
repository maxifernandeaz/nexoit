import { createHash, randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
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
import { User } from '../src/database/entities/user.entity.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import { truncateAll } from './helpers/test-db.js';

describe('Invitations Endpoints (e2e) - POST & GET /api/invitations', () => {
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
    return repo.save(
      repo.create({
        id: randomUUID(),
        email: params.email ?? `user-${randomUUID()}@example.com`,
        fullName: params.fullName ?? 'Test User',
        passwordHash: 'dummy-hash',
        platformRole: params.platformRole ?? null,
        isActive: params.isActive ?? true,
        deletedAt: params.deletedAt ?? null,
        sessionVersion: params.sessionVersion ?? 0,
      }),
    );
  }

  async function createDbOrganization(params: {
    name: string;
    slug: string;
    type: OrganizationType;
    status?: OrganizationStatus;
    mspId?: string | null;
  }): Promise<Organization> {
    const repo = dataSource.getRepository(Organization);
    return repo.save(
      repo.create({
        id: randomUUID(),
        name: params.name,
        slug: params.slug,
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

  describe('POST /api/invitations', () => {
    it('PLATFORM_ADMIN hace bootstrap de MSP_ADMIN con Cache-Control: no-store y token único SHA-256', async () => {
      const platformAdmin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const msp = await createDbOrganization({
        name: 'MSP Bootstrap',
        slug: 'msp-bootstrap',
        type: OrganizationType.MSP,
      });
      const token = signAccessToken({ user: platformAdmin });

      const res = await request(app.getHttpServer())
        .post('/api/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          email: '  First.Admin@MSP.com ',
          role: Role.MSP_ADMIN,
          organizationId: msp.id,
        })
        .expect(201);

      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body.email).toBe('first.admin@msp.com');
      expect(res.body.organizationId).toBe(msp.id);
      expect(res.body.role).toBe(Role.MSP_ADMIN);
      expect(res.body.status).toBe('PENDING');
      expect(res.body.invitationToken).toMatch(/^[A-Za-z0-9_-]{43}$/);

      const saved = await dataSource
        .getRepository(Invitation)
        .createQueryBuilder('inv')
        .addSelect('inv.tokenHash')
        .where('inv.id = :id', { id: res.body.id })
        .getOneOrFail();

      const expectedHash = createHash('sha256')
        .update(res.body.invitationToken as string, 'utf8')
        .digest('hex');
      expect(saved.tokenHash).toBe(expectedHash);

      const audit = await dataSource.getRepository(AuditLog).findOne({
        where: { action: 'invitation.created', entityId: saved.id },
      });
      expect(audit).not.toBeNull();
      expect(JSON.stringify(audit?.metadata)).not.toContain(
        res.body.invitationToken,
      );
    });

    it('PLATFORM_ADMIN recibe 403 si intenta invitar MSP_TECHNICIAN y 404 + audit en CLIENT', async () => {
      const platformAdmin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const msp = await createDbOrganization({
        name: 'MSP Uno',
        slug: 'msp-uno',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client Uno',
        slug: 'client-uno',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });
      const token = signAccessToken({ user: platformAdmin });

      await request(app.getHttpServer())
        .post('/api/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          email: 'tech@msp.com',
          role: Role.MSP_TECHNICIAN,
          organizationId: msp.id,
        })
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          email: 'user@client.com',
          role: Role.CLIENT_USER,
          organizationId: client.id,
        })
        .expect(404);

      const audit = await dataSource.getRepository(AuditLog).findOne({
        where: { action: 'auth.cross_tenant_denied', entityId: client.id },
      });
      expect(audit).not.toBeNull();
    });

    it('MSP_ADMIN revoca invitación pendiente previa del mismo (organizationId, email) y rechaza usuario inactivo con 409', async () => {
      const mspAdmin = await createDbUser();
      const msp = await createDbOrganization({
        name: 'MSP Principal',
        slug: 'msp-principal',
        type: OrganizationType.MSP,
      });
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      const token = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      const first = await request(app.getHttpServer())
        .post('/api/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          email: 'tech@msp.com',
          role: Role.MSP_TECHNICIAN,
        })
        .expect(201);

      const second = await request(app.getHttpServer())
        .post('/api/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          email: 'TECH@msp.com',
          role: Role.MSP_TECHNICIAN,
        })
        .expect(201);

      const firstDb = await dataSource
        .getRepository(Invitation)
        .findOneByOrFail({ id: first.body.id });
      const secondDb = await dataSource
        .getRepository(Invitation)
        .findOneByOrFail({ id: second.body.id });
      expect(firstDb.revokedAt).not.toBeNull();
      expect(secondDb.revokedAt).toBeNull();

      await createDbUser({
        email: 'disabled@msp.com',
        isActive: false,
      });
      await request(app.getHttpServer())
        .post('/api/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          email: 'disabled@msp.com',
          role: Role.MSP_TECHNICIAN,
        })
        .expect(409);
    });

    it('CLIENT_ADMIN solo puede invitar CLIENT_USER en su propia CLIENT', async () => {
      const msp = await createDbOrganization({
        name: 'MSP',
        slug: 'msp-c',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client',
        slug: 'client-c',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });
      const clientAdmin = await createDbUser();
      await createDbMembership({
        userId: clientAdmin.id,
        organizationId: client.id,
        role: Role.CLIENT_ADMIN,
      });
      const token = signAccessToken({
        user: clientAdmin,
        org: client,
        role: Role.CLIENT_ADMIN,
      });

      await request(app.getHttpServer())
        .post('/api/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          email: 'enduser@client.com',
          role: Role.CLIENT_USER,
        })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({
          email: 'otheradmin@client.com',
          role: Role.CLIENT_ADMIN,
        })
        .expect(403);
    });
  });

  describe('GET /api/invitations', () => {
    it('lista invitaciones filtradas por status, rol de CLIENT_ADMIN y permite lectura en CLIENT SUSPENDED para MSP_ADMIN', async () => {
      const msp = await createDbOrganization({
        name: 'MSP List',
        slug: 'msp-list',
        type: OrganizationType.MSP,
      });
      const suspendedClient = await createDbOrganization({
        name: 'Client Suspended',
        slug: 'client-suspended',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });
      const mspAdmin = await createDbUser();
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const activeClient = await createDbOrganization({
        name: 'Client Active',
        slug: 'client-active',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });
      const clientAdmin = await createDbUser();
      await createDbMembership({
        userId: clientAdmin.id,
        organizationId: activeClient.id,
        role: Role.CLIENT_ADMIN,
      });

      const invRepo = dataSource.getRepository(Invitation);
      await invRepo.save([
        invRepo.create({
          id: randomUUID(),
          email: 'pending@susp.com',
          organizationId: suspendedClient.id,
          role: Role.CLIENT_USER,
          tokenHash: 'hash-1',
          invitedById: mspAdmin.id,
          expiresAt: new Date(Date.now() + 86400000),
        }),
        invRepo.create({
          id: randomUUID(),
          email: 'admin@active.com',
          organizationId: activeClient.id,
          role: Role.CLIENT_ADMIN,
          tokenHash: 'hash-2',
          invitedById: mspAdmin.id,
          expiresAt: new Date(Date.now() + 86400000),
        }),
        invRepo.create({
          id: randomUUID(),
          email: 'user@active.com',
          organizationId: activeClient.id,
          role: Role.CLIENT_USER,
          tokenHash: 'hash-3',
          invitedById: clientAdmin.id,
          expiresAt: new Date(Date.now() + 86400000),
        }),
      ]);

      const mspToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });
      const suspRes = await request(app.getHttpServer())
        .get(`/api/invitations?organizationId=${suspendedClient.id}`)
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(200);
      expect(suspRes.body.items).toHaveLength(1);
      expect(suspRes.body.items[0].email).toBe('pending@susp.com');

      const clientToken = signAccessToken({
        user: clientAdmin,
        org: activeClient,
        role: Role.CLIENT_ADMIN,
      });
      const clientRes = await request(app.getHttpServer())
        .get('/api/invitations?status=PENDING')
        .set('Authorization', `Bearer ${clientToken}`)
        .expect(200);
      expect(clientRes.body.items).toHaveLength(1);
      expect(clientRes.body.items[0].email).toBe('user@active.com');
    });
  });

  describe('DELETE /api/invitations/:id', () => {
    it('revoca invitación pendiente con 200 OK, auditoría y es idempotente sin duplicar auditoría', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Revoke',
        slug: 'msp-revoke',
        type: OrganizationType.MSP,
      });
      const mspAdmin = await createDbUser();
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });
      const token = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      const created = await request(app.getHttpServer())
        .post('/api/invitations')
        .set('Authorization', `Bearer ${token}`)
        .send({ email: 'revokable@msp.com', role: Role.MSP_TECHNICIAN })
        .expect(201);

      const firstDel = await request(app.getHttpServer())
        .delete(`/api/invitations/${created.body.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(firstDel.body.status).toBe('REVOKED');
      expect(firstDel.body.revokedAt).not.toBeNull();

      const secondDel = await request(app.getHttpServer())
        .delete(`/api/invitations/${created.body.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(secondDel.body.status).toBe('REVOKED');

      const audits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'invitation.revoked', entityId: created.body.id },
      });
      expect(audits).toHaveLength(1);
    });

    it('retorna 403 por rol inválido, 404 cross-tenant con auditoría y 409 en aceptada/expirada/suspendida', async () => {
      const platformAdmin = await createDbUser({
        platformRole: Role.PLATFORM_ADMIN,
      });
      const msp = await createDbOrganization({
        name: 'MSP Del',
        slug: 'msp-del',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client Del',
        slug: 'client-del',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });
      const suspClient = await createDbOrganization({
        name: 'Client Susp',
        slug: 'client-susp-del',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });
      const mspAdmin = await createDbUser();
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const invRepo = dataSource.getRepository(Invitation);
      const techInv = await invRepo.save(
        invRepo.create({
          id: randomUUID(),
          email: 'tech@msp.com',
          organizationId: msp.id,
          role: Role.MSP_TECHNICIAN,
          tokenHash: 'h-tech',
          invitedById: mspAdmin.id,
          expiresAt: new Date(Date.now() + 86400000),
        }),
      );
      const clientInv = await invRepo.save(
        invRepo.create({
          id: randomUUID(),
          email: 'user@client.com',
          organizationId: client.id,
          role: Role.CLIENT_USER,
          tokenHash: 'h-client',
          invitedById: mspAdmin.id,
          expiresAt: new Date(Date.now() + 86400000),
        }),
      );
      const acceptedInv = await invRepo.save(
        invRepo.create({
          id: randomUUID(),
          email: 'acc@msp.com',
          organizationId: msp.id,
          role: Role.MSP_TECHNICIAN,
          tokenHash: 'h-acc',
          invitedById: mspAdmin.id,
          expiresAt: new Date(Date.now() + 86400000),
          acceptedAt: new Date(),
        }),
      );
      const expiredInv = await invRepo.save(
        invRepo.create({
          id: randomUUID(),
          email: 'exp@msp.com',
          organizationId: msp.id,
          role: Role.MSP_TECHNICIAN,
          tokenHash: 'h-exp',
          invitedById: mspAdmin.id,
          expiresAt: new Date(Date.now() - 1000),
        }),
      );
      const suspInv = await invRepo.save(
        invRepo.create({
          id: randomUUID(),
          email: 'susp@client.com',
          organizationId: suspClient.id,
          role: Role.CLIENT_USER,
          tokenHash: 'h-susp',
          invitedById: mspAdmin.id,
          expiresAt: new Date(Date.now() + 86400000),
        }),
      );

      const platformToken = signAccessToken({ user: platformAdmin });
      const mspToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      await request(app.getHttpServer())
        .delete(`/api/invitations/${techInv.id}`)
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .delete(`/api/invitations/${clientInv.id}`)
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(404);

      const crossAudit = await dataSource.getRepository(AuditLog).findOne({
        where: { action: 'auth.cross_tenant_denied', entityId: client.id },
      });
      expect(crossAudit).not.toBeNull();

      await request(app.getHttpServer())
        .delete(`/api/invitations/${acceptedInv.id}`)
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(409);

      await request(app.getHttpServer())
        .delete(`/api/invitations/${expiredInv.id}`)
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(409);

      await request(app.getHttpServer())
        .delete(`/api/invitations/${suspInv.id}`)
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(409);
    });
  });

  describe('POST /api/invitations/preview & POST /api/invitations/accept', () => {
    it('preview retorna 200 con Cache-Control: no-store y accept crea usuario nuevo y membership', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Accept',
        slug: 'msp-accept',
        type: OrganizationType.MSP,
      });
      const mspAdmin = await createDbUser();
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

      const created = await request(app.getHttpServer())
        .post('/api/invitations')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ email: 'new.tech@msp.com', role: Role.MSP_TECHNICIAN })
        .expect(201);

      const rawToken = created.body.invitationToken as string;

      const previewRes = await request(app.getHttpServer())
        .post('/api/invitations/preview')
        .send({ token: rawToken })
        .expect(200);

      expect(previewRes.headers['cache-control']).toBe('no-store');
      expect(previewRes.body).toMatchObject({
        email: 'new.tech@msp.com',
        organizationId: msp.id,
        organizationName: 'MSP Accept',
        organizationType: OrganizationType.MSP,
        role: Role.MSP_TECHNICIAN,
        existingUser: false,
      });

      const acceptRes = await request(app.getHttpServer())
        .post('/api/invitations/accept')
        .send({
          token: rawToken,
          password: '  ClaveSegura!2026  ',
          fullName: '  Nuevo Técnico  ',
        })
        .expect(200);

      expect(acceptRes.body.email).toBe('new.tech@msp.com');
      expect(acceptRes.body.fullName).toBe('Nuevo Técnico');
      expect(acceptRes.body.membership.role).toBe(Role.MSP_TECHNICIAN);
      expect(acceptRes.body.membership.isActive).toBe(true);

      const savedUser = await dataSource
        .getRepository(User)
        .createQueryBuilder('u')
        .addSelect('u.passwordHash')
        .where('u.email = :email', { email: 'new.tech@msp.com' })
        .getOneOrFail();
      expect(
        await bcrypt.compare('  ClaveSegura!2026  ', savedUser.passwordHash),
      ).toBe(true);

      await request(app.getHttpServer())
        .post('/api/invitations/preview')
        .send({ token: rawToken })
        .expect(404);
    });

    it('accept para usuario existente verifica contraseña actual sin sobrescribirla y rechaza 401 si es incorrecta', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Existing',
        slug: 'msp-existing',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client Existing',
        slug: 'client-existing',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });
      const mspAdmin = await createDbUser();
      await createDbMembership({
        userId: mspAdmin.id,
        organizationId: msp.id,
        role: Role.MSP_ADMIN,
      });

      const existingHash = await bcrypt.hash('MiClaveActual!2026', 10);
      const existingUser = await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          id: randomUUID(),
          email: 'existing@client.com',
          fullName: 'Nombre Original',
          passwordHash: existingHash,
          platformRole: null,
          isActive: true,
          deletedAt: null,
          sessionVersion: 0,
        }),
      );

      const adminToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      const created = await request(app.getHttpServer())
        .post('/api/invitations')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: 'existing@client.com',
          role: Role.CLIENT_USER,
          organizationId: client.id,
        })
        .expect(201);

      const rawToken = created.body.invitationToken as string;

      const previewRes = await request(app.getHttpServer())
        .post('/api/invitations/preview')
        .send({ token: rawToken })
        .expect(200);
      expect(previewRes.body.existingUser).toBe(true);

      await request(app.getHttpServer())
        .post('/api/invitations/accept')
        .send({
          token: rawToken,
          password: 'ClaveEquivocada!2026',
        })
        .expect(401);

      const acceptRes = await request(app.getHttpServer())
        .post('/api/invitations/accept')
        .send({
          token: rawToken,
          password: 'MiClaveActual!2026',
          fullName: 'Intento Sobrescribir',
        })
        .expect(200);

      expect(acceptRes.body.id).toBe(existingUser.id);
      expect(acceptRes.body.fullName).toBe('Nombre Original');
      expect(acceptRes.body.membership.organizationId).toBe(client.id);
    });

    it('preview retorna 404 genérico si la MSP padre de una CLIENT está SUSPENDED', async () => {
      const msp = await createDbOrganization({
        name: 'MSP Susp',
        slug: 'msp-susp-prev',
        type: OrganizationType.MSP,
      });
      const client = await createDbOrganization({
        name: 'Client Active',
        slug: 'client-act-prev',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });
      const mspAdmin = await createDbUser();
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

      const created = await request(app.getHttpServer())
        .post('/api/invitations')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: 'u@client.com',
          role: Role.CLIENT_USER,
          organizationId: client.id,
        })
        .expect(201);

      await dataSource
        .getRepository(Organization)
        .update({ id: msp.id }, { status: OrganizationStatus.SUSPENDED });

      await request(app.getHttpServer())
        .post('/api/invitations/preview')
        .send({ token: created.body.invitationToken })
        .expect(404);
    });
  });
});
