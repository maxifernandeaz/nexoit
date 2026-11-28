import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { Asset } from '../src/database/entities/asset.entity.js';
import {
  AssetCategory,
  AssetStatus,
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../src/database/entities/enums.js';
import { Membership } from '../src/database/entities/membership.entity.js';
import { Organization } from '../src/database/entities/organization.entity.js';
import { User } from '../src/database/entities/user.entity.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import { CSRF_HEADERS } from './helpers/csrf.js';
import { truncateAll } from './helpers/test-db.js';

describe('Assets Endpoints (e2e) - Concurrencia', () => {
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

  function http() {
    const server = app.getHttpServer();
    return {
      post: (urlPath: string) => request(server).post(urlPath).set(CSRF_HEADERS),
      patch: (urlPath: string) =>
        request(server).patch(urlPath).set(CSRF_HEADERS),
      delete: (urlPath: string) =>
        request(server).delete(urlPath).set(CSRF_HEADERS),
    };
  }

  async function createDbUser(
    params: {
      email?: string;
      fullName?: string;
      platformRole?: Role | null;
    } = {},
  ): Promise<User> {
    const repo = dataSource.getRepository(User);
    return repo.save(
      repo.create({
        id: randomUUID(),
        email: params.email ?? `user-${randomUUID()}@example.com`,
        fullName: params.fullName ?? 'Concurrency User',
        passwordHash: 'dummy-hash',
        platformRole: params.platformRole ?? null,
        isActive: true,
        deletedAt: null,
        sessionVersion: 0,
      }),
    );
  }

  async function createDbOrganization(params: {
    name?: string;
    slug?: string;
    type: OrganizationType;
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
        status: OrganizationStatus.ACTIVE,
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

  async function createDbAsset(params: {
    organizationId: string;
    assignedUserId?: string | null;
    name?: string;
    status?: AssetStatus;
  }): Promise<Asset> {
    const repo = dataSource.getRepository(Asset);
    return repo.save(
      repo.create({
        id: randomUUID(),
        organizationId: params.organizationId,
        assignedUserId: params.assignedUserId ?? null,
        name: params.name ?? 'Asset Race',
        category: AssetCategory.LAPTOP,
        status: params.status ?? AssetStatus.ACTIVE,
        deletedAt: null,
      }),
    );
  }

  function signAccessToken(params: {
    user: User;
    org: Organization;
    role: Role;
  }): string {
    return tokenService.generateAccessToken({
      userId: params.user.id,
      orgId: params.org.id,
      mspId:
        params.org.type === OrganizationType.MSP
          ? params.org.id
          : params.org.mspId,
      role: params.role,
      platformRole: params.user.platformRole,
      sessionVersion: params.user.sessionVersion,
    });
  }

  it('colisión concurrente de assetTag en POST /api/assets resuelve exactamente un 201 y un 409', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const client = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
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

    const [resA, resB] = await Promise.all([
      http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: client.id,
          name: 'Notebook Uno',
          assetTag: 'nb-race-01',
          category: AssetCategory.LAPTOP,
        }),
      http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: client.id,
          name: 'Notebook Dos',
          assetTag: ' NB-RACE-01 ',
          category: AssetCategory.LAPTOP,
        }),
    ]);

    expect([resA.status, resB.status].sort((a, b) => a - b)).toEqual([201, 409]);

    const assets = await dataSource.getRepository(Asset).find({
      where: { organizationId: client.id, assetTag: 'NB-RACE-01' },
      withDeleted: false,
    });
    expect(assets).toHaveLength(1);
  });

  it('asignación concurrente de activo y desactivación de membership nunca deja assignedUserId apuntando a membership inactiva ni produce deadlocks', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const client = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const mspAdmin = await createDbUser();
    const clientUser = await createDbUser();

    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });
    await createDbMembership({
      userId: clientUser.id,
      organizationId: client.id,
      role: Role.CLIENT_USER,
    });

    const existingAsset = await createDbAsset({
      organizationId: client.id,
      assignedUserId: null,
      name: 'Workstation Stock',
      status: AssetStatus.IN_STOCK,
    });

    const token = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    const [patchAssetRes, createAssetRes, deactivateRes] = await Promise.all([
      http()
        .patch(`/api/assets/${existingAsset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          status: AssetStatus.ACTIVE,
          assignedUserId: clientUser.id,
        }),
      http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: client.id,
          name: 'Laptop Concurrente',
          category: AssetCategory.LAPTOP,
          assignedUserId: clientUser.id,
        }),
      http()
        .patch(`/api/users/${clientUser.id}/membership`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: client.id,
          isActive: false,
        }),
    ]);

    expect([200, 400]).toContain(patchAssetRes.status);
    expect([201, 400]).toContain(createAssetRes.status);
    expect(deactivateRes.status).toBe(200);

    const membership = await dataSource.getRepository(Membership).findOne({
      where: { userId: clientUser.id, organizationId: client.id },
    });
    expect(membership?.isActive).toBe(false);

    const orphanedAssigned = await dataSource.getRepository(Asset).find({
      where: { assignedUserId: clientUser.id },
      withDeleted: false,
    });
    expect(orphanedAssigned).toHaveLength(0);
  });

  it('PATCH concurrente sobre activo asignado y baja de usuario (DELETE /api/users/:id) evita entidad stale y nunca deja assignedUserId apuntando a usuario eliminado', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const client = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const mspAdmin = await createDbUser();
    const clientUser = await createDbUser();

    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });
    await createDbMembership({
      userId: clientUser.id,
      organizationId: client.id,
      role: Role.CLIENT_USER,
    });

    const assignedAsset = await createDbAsset({
      organizationId: client.id,
      assignedUserId: clientUser.id,
      name: 'Laptop Asignada Race',
      status: AssetStatus.ACTIVE,
    });

    const token = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    const [patchRes, createRes, deleteUserRes] = await Promise.all([
      http()
        .patch(`/api/assets/${assignedAsset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ location: 'Sala Reubicada' }),
      http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: client.id,
          name: 'Monitor Asignado Race',
          category: AssetCategory.PERIPHERAL,
          assignedUserId: clientUser.id,
        }),
      http()
        .delete(`/api/users/${clientUser.id}?organizationId=${client.id}`)
        .set('Authorization', `Bearer ${token}`),
    ]);

    expect(patchRes.status).toBe(200);
    expect([201, 400]).toContain(createRes.status);
    expect(deleteUserRes.status).toBe(204);

    const deletedUser = await dataSource.getRepository(User).findOne({
      where: { id: clientUser.id },
      withDeleted: true,
    });
    expect(deletedUser?.deletedAt).not.toBeNull();

    const reloadedAsset = await dataSource.getRepository(Asset).findOne({
      where: { id: assignedAsset.id },
    });
    expect(reloadedAsset?.location).toBe('Sala Reubicada');
    expect(reloadedAsset?.assignedUserId).toBeNull();

    const orphanedAssigned = await dataSource.getRepository(Asset).find({
      where: { assignedUserId: clientUser.id },
      withDeleted: false,
    });
    expect(orphanedAssigned).toHaveLength(0);
  });

  it('creación concurrente de activo con baja de CLIENT (DELETE /api/organizations/:id) mantiene invariante sin activos huérfanos', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const client = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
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

    const [createAssetRes, deleteOrgRes] = await Promise.all([
      http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: client.id,
          name: 'Activo vs Baja Org',
          category: AssetCategory.SERVER,
        }),
      http()
        .delete(`/api/organizations/${client.id}`)
        .set('Authorization', `Bearer ${token}`),
    ]);

    const reloadedClient = await dataSource.getRepository(Organization).findOne({
      where: { id: client.id },
      withDeleted: true,
    });
    const activeAssetsCount = await dataSource.getRepository(Asset).count({
      where: { organizationId: client.id },
      withDeleted: false,
    });

    if (deleteOrgRes.status === 204) {
      expect(createAssetRes.status).toBe(404);
      expect(reloadedClient?.deletedAt).not.toBeNull();
      expect(activeAssetsCount).toBe(0);
    } else {
      expect(deleteOrgRes.status).toBe(409);
      expect(createAssetRes.status).toBe(201);
      expect(reloadedClient?.deletedAt).toBeNull();
      expect(activeAssetsCount).toBe(1);
    }
  });
});
