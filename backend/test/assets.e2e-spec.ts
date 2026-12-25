import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { Asset } from '../src/database/entities/asset.entity.js';
import { AuditLog } from '../src/database/entities/audit-log.entity.js';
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

describe('Assets Endpoints (e2e)', () => {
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
      get: (urlPath: string) => request(server).get(urlPath),
      post: (urlPath: string) =>
        request(server).post(urlPath).set(CSRF_HEADERS),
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
    name?: string;
    slug?: string;
    type: OrganizationType;
    status?: OrganizationStatus;
    mspId?: string | null;
    deletedAt?: Date | null;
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
    assetTag?: string | null;
    category?: AssetCategory;
    status?: AssetStatus;
    brand?: string | null;
    model?: string | null;
    serialNumber?: string | null;
    location?: string | null;
    notes?: string | null;
    specifications?: Record<string, string | number | boolean | null> | null;
    createdAt?: Date;
    deletedAt?: Date | null;
  }): Promise<Asset> {
    const repo = dataSource.getRepository(Asset);
    return repo.save(
      repo.create({
        id: randomUUID(),
        organizationId: params.organizationId,
        assignedUserId: params.assignedUserId ?? null,
        name: params.name ?? 'Asset Test',
        assetTag: params.assetTag ?? null,
        category: params.category ?? AssetCategory.LAPTOP,
        status: params.status ?? AssetStatus.ACTIVE,
        brand: params.brand ?? null,
        model: params.model ?? null,
        serialNumber: params.serialNumber ?? null,
        location: params.location ?? null,
        notes: params.notes ?? null,
        specifications: params.specifications ?? null,
        deletedAt: params.deletedAt ?? null,
        ...(params.createdAt ? { createdAt: params.createdAt } : {}),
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

  async function setupTenantFixture() {
    const msp = await createDbOrganization({
      name: 'MSP Principal',
      slug: 'msp-principal',
      type: OrganizationType.MSP,
    });
    const clientA = await createDbOrganization({
      name: 'Cliente Alfa',
      slug: 'cliente-alfa',
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const clientB = await createDbOrganization({
      name: 'Cliente Beta',
      slug: 'cliente-beta',
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });

    const mspAdmin = await createDbUser({ fullName: 'MSP Admin' });
    const mspTech = await createDbUser({ fullName: 'MSP Tech' });
    const clientAdmin = await createDbUser({ fullName: 'Client Admin' });
    const clientUser = await createDbUser({ fullName: 'Client User' });
    const platformAdmin = await createDbUser({
      fullName: 'Platform Admin',
      platformRole: Role.PLATFORM_ADMIN,
    });

    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });
    await createDbMembership({
      userId: mspTech.id,
      organizationId: msp.id,
      role: Role.MSP_TECHNICIAN,
    });
    await createDbMembership({
      userId: clientAdmin.id,
      organizationId: clientA.id,
      role: Role.CLIENT_ADMIN,
    });
    await createDbMembership({
      userId: clientUser.id,
      organizationId: clientA.id,
      role: Role.CLIENT_USER,
    });

    return {
      msp,
      clientA,
      clientB,
      mspAdmin,
      mspTech,
      clientAdmin,
      clientUser,
      platformAdmin,
    };
  }

  describe('Matriz de roles y autorización', () => {
    it('PLATFORM_ADMIN recibe 403 en todos los endpoints de /api/assets', async () => {
      const { platformAdmin, clientA } = await setupTenantFixture();
      const asset = await createDbAsset({
        organizationId: clientA.id,
        name: 'Server 1',
        category: AssetCategory.SERVER,
        status: AssetStatus.IN_STOCK,
      });
      const token = signAccessToken({ user: platformAdmin });

      await http()
        .get('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
      await http()
        .get(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
      await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: clientA.id,
          name: 'Blocked',
          category: AssetCategory.OTHER,
        })
        .expect(403);
      await http()
        .patch(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Blocked' })
        .expect(403);
      await http()
        .delete(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
    });

    it('CLIENT_USER solo puede leer todos los activos de su CLIENT y recibe 403 en mutaciones', async () => {
      const { clientA, clientAdmin, clientUser } = await setupTenantFixture();
      const assignedToOther = await createDbAsset({
        organizationId: clientA.id,
        assignedUserId: clientAdmin.id,
        name: 'Laptop Admin',
      });
      const unassignedAsset = await createDbAsset({
        organizationId: clientA.id,
        name: 'Switch Libre',
        category: AssetCategory.NETWORK,
        status: AssetStatus.IN_STOCK,
      });

      const token = signAccessToken({
        user: clientUser,
        org: clientA,
        role: Role.CLIENT_USER,
      });

      const listRes = await http()
        .get('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(listRes.body.items).toHaveLength(2);

      const getRes = await http()
        .get(`/api/assets/${assignedToOther.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(getRes.body.id).toBe(assignedToOther.id);

      await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Nuevo', category: AssetCategory.LAPTOP })
        .expect(403);
      await http()
        .patch(`/api/assets/${unassignedAsset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Modificado' })
        .expect(403);
      await http()
        .delete(`/api/assets/${unassignedAsset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
    });

    it('MSP_TECHNICIAN puede crear, leer y editar (sesión MSP y CLIENT) pero recibe 403 en DELETE', async () => {
      const { msp, clientA, mspTech } = await setupTenantFixture();
      const mspSessionToken = signAccessToken({
        user: mspTech,
        org: msp,
        role: Role.MSP_TECHNICIAN,
      });
      const clientSessionToken = signAccessToken({
        user: mspTech,
        org: clientA,
        role: Role.MSP_TECHNICIAN,
      });

      const createdRes = await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${mspSessionToken}`)
        .send({
          organizationId: clientA.id,
          name: 'Workstation Tech',
          category: AssetCategory.WORKSTATION,
        })
        .expect(201);

      await http()
        .patch(`/api/assets/${createdRes.body.id}`)
        .set('Authorization', `Bearer ${clientSessionToken}`)
        .send({ location: 'Sala IT' })
        .expect(200);

      await http()
        .delete(`/api/assets/${createdRes.body.id}`)
        .set('Authorization', `Bearer ${mspSessionToken}`)
        .expect(403);

      await http()
        .delete(`/api/assets/${createdRes.body.id}`)
        .set('Authorization', `Bearer ${clientSessionToken}`)
        .expect(403);
    });
  });

  describe('POST /api/assets - Creación, validaciones y unicidad', () => {
    it('crea activo normalizando campos, valida specifications, evita deletedAt y audita asset.created', async () => {
      const { msp, clientA, mspAdmin, clientUser } = await setupTenantFixture();
      const token = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      // En sesión MSP exige organizationId
      await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Sin Org', category: AssetCategory.LAPTOP })
        .expect(400);

      const createRes = await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: clientA.id,
          assignedUserId: clientUser.id,
          name: '  Laptop Dell Latitude 5540  ',
          assetTag: '  nb-001  ',
          category: AssetCategory.LAPTOP,
          brand: '  Dell  ',
          model: '   ',
          serialNumber: '  SN-DUP-1  ',
          location: '',
          notes: '  Asignada a soporte\nTurno mañana  ',
          specifications: {
            ' cpu ': 'Core i7',
            ramGb: 16,
            docked: true,
            extra: null,
          },
        })
        .expect(201);

      expect(createRes.body).toMatchObject({
        organizationId: clientA.id,
        organization: {
          id: clientA.id,
          name: clientA.name,
          slug: clientA.slug,
          status: OrganizationStatus.ACTIVE,
        },
        assignedUserId: clientUser.id,
        assignedUser: {
          id: clientUser.id,
          email: clientUser.email,
          fullName: clientUser.fullName,
        },
        name: 'Laptop Dell Latitude 5540',
        assetTag: 'NB-001',
        category: AssetCategory.LAPTOP,
        status: AssetStatus.ACTIVE,
        brand: 'Dell',
        model: null,
        serialNumber: 'SN-DUP-1',
        location: null,
        notes: 'Asignada a soporte\nTurno mañana',
        specifications: {
          cpu: 'Core i7',
          ramGb: 16,
          docked: true,
          extra: null,
        },
      });
      expect(createRes.body).not.toHaveProperty('deletedAt');

      // serialNumber duplicado está permitido en la misma organización
      await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: clientA.id,
          name: 'Otra Laptop Mismo Serial',
          category: AssetCategory.LAPTOP,
          serialNumber: 'SN-DUP-1',
        })
        .expect(201);

      // assetTag duplicado en la misma CLIENT -> 409
      await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: clientA.id,
          name: 'Laptop Duplicada',
          assetTag: 'nb-001',
          category: AssetCategory.LAPTOP,
        })
        .expect(409);

      const audit = await dataSource.getRepository(AuditLog).findOne({
        where: { action: 'asset.created', entityId: createRes.body.id },
      });
      expect(audit).not.toBeNull();
      expect(audit?.organizationId).toBe(clientA.id);
      expect(audit?.metadata).toEqual({
        category: AssetCategory.LAPTOP,
        status: AssetStatus.ACTIVE,
        assetTag: 'NB-001',
        assignedUserId: clientUser.id,
      });
    });

    it('rechaza con 400 assignedUserId inválido (MSP sin membership en CLIENT, inactivo, eliminado o de otra CLIENT) y status IN_STOCK/RETIRED con usuario', async () => {
      const { msp, clientA, clientB, mspAdmin } = await setupTenantFixture();
      const token = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      const userInClientB = await createDbUser({
        fullName: 'Other Client Member',
      });
      await createDbMembership({
        userId: userInClientB.id,
        organizationId: clientB.id,
        role: Role.CLIENT_USER,
      });

      const inactiveMembershipUser = await createDbUser({
        fullName: 'Inactive Membership',
      });
      await createDbMembership({
        userId: inactiveMembershipUser.id,
        organizationId: clientA.id,
        role: Role.CLIENT_USER,
        isActive: false,
      });

      const inactiveUser = await createDbUser({
        fullName: 'Inactive User',
        isActive: false,
      });
      await createDbMembership({
        userId: inactiveUser.id,
        organizationId: clientA.id,
        role: Role.CLIENT_USER,
      });

      const deletedUser = await createDbUser({
        fullName: 'Deleted User',
        deletedAt: new Date(),
      });
      await createDbMembership({
        userId: deletedUser.id,
        organizationId: clientA.id,
        role: Role.CLIENT_USER,
      });

      const expectedMsg =
        'El usuario asignado no pertenece a la empresa cliente o no se encuentra activo';

      for (const invalidUserId of [
        mspAdmin.id, // MSP_ADMIN sin membership directa en clientA
        userInClientB.id,
        inactiveMembershipUser.id,
        inactiveUser.id,
        deletedUser.id,
        randomUUID(),
      ]) {
        const res = await http()
          .post('/api/assets')
          .set('Authorization', `Bearer ${token}`)
          .send({
            organizationId: clientA.id,
            assignedUserId: invalidUserId,
            name: 'Laptop Test',
            category: AssetCategory.LAPTOP,
          })
          .expect(400);
        expect(res.body.message).toBe(expectedMsg);
      }

      // IN_STOCK / RETIRED con assignedUserId -> 400
      await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: clientA.id,
          assignedUserId: mspAdmin.id,
          name: 'Stock Con Usuario',
          category: AssetCategory.LAPTOP,
          status: AssetStatus.IN_STOCK,
        })
        .expect(400);

      // specifications inválidas -> 400
      await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: clientA.id,
          name: 'Bad Specs Array',
          category: AssetCategory.LAPTOP,
          specifications: ['a'],
        })
        .expect(400);

      await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: clientA.id,
          name: 'Bad Specs Nested',
          category: AssetCategory.LAPTOP,
          specifications: { cpu: { cores: 8 } },
        })
        .expect(400);

      await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: clientA.id,
          name: 'Bad Specs Constructor',
          category: AssetCategory.LAPTOP,
          specifications: { ' constructor ': 'bad' },
        })
        .expect(400);

      await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: clientA.id,
          name: 'Bad Specs Prototype',
          category: AssetCategory.LAPTOP,
          specifications: { ' prototype ': 'bad' },
        })
        .expect(400);

      const over30Specs: Record<string, number> = {};
      for (let i = 1; i <= 31; i += 1) {
        over30Specs[`k${i}`] = i;
      }
      await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: clientA.id,
          name: 'Bad Specs Over 30',
          category: AssetCategory.LAPTOP,
          specifications: over30Specs,
        })
        .expect(400);
    });
  });

  describe('GET /api/assets - Listado agregado MSP, filtros y búsqueda', () => {
    it('soporta listado agregado MSP (incluyendo CLIENT SUSPENDED), orden determinístico, filtros y ?unassigned=false', async () => {
      const { msp, clientA, clientB, mspAdmin, clientAdmin, clientUser } =
        await setupTenantFixture();

      const suspendedClient = await createDbOrganization({
        name: 'Cliente Suspendido',
        slug: 'cliente-suspendido',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });

      const a1 = await createDbAsset({
        organizationId: clientA.id,
        assignedUserId: clientUser.id,
        name: 'Laptop Alpha 100%',
        assetTag: 'NB-A1',
        category: AssetCategory.LAPTOP,
        status: AssetStatus.ACTIVE,
        serialNumber: 'SN_UNDER_1',
        location: 'C:\\Deposito\\Rack1',
        createdAt: new Date('2026-11-28T01:00:00.000Z'),
      });
      const a2 = await createDbAsset({
        organizationId: clientB.id,
        assignedUserId: null,
        name: 'Router Core',
        assetTag: 'NET-B1',
        category: AssetCategory.NETWORK,
        status: AssetStatus.IN_STOCK,
        createdAt: new Date('2026-11-28T02:00:00.000Z'),
      });
      const a3 = await createDbAsset({
        organizationId: suspendedClient.id,
        assignedUserId: null,
        name: 'Impresora Suspendida',
        assetTag: 'PRN-S1',
        category: AssetCategory.PRINTER,
        status: AssetStatus.IN_MAINTENANCE,
        createdAt: new Date('2026-11-28T03:00:00.000Z'),
      });
      // Activo eliminado no debe listarse
      await createDbAsset({
        organizationId: clientA.id,
        name: 'Eliminado',
        status: AssetStatus.IN_STOCK,
        deletedAt: new Date(),
      });

      const mspToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      // Agregado MSP incluye clientA, clientB y suspendedClient ordenado createdAt DESC
      const allRes = await http()
        .get('/api/assets')
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(200);
      expect(allRes.body.items.map((i: { id: string }) => i.id)).toEqual([
        a3.id,
        a2.id,
        a1.id,
      ]);
      expect(allRes.body.meta).toEqual({
        page: 1,
        limit: 20,
        total: 3,
        totalPages: 1,
      });

      // Filtrado por organizationId (incluida CLIENT SUSPENDED)
      const byOrgRes = await http()
        .get(`/api/assets?organizationId=${suspendedClient.id}`)
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(200);
      expect(byOrgRes.body.items).toHaveLength(1);
      expect(byOrgRes.body.items[0].id).toBe(a3.id);

      // Filtros category, status, assignedUserId
      const byAssignedRes = await http()
        .get(
          `/api/assets?category=${AssetCategory.LAPTOP}&status=${AssetStatus.ACTIVE}&assignedUserId=${clientUser.id}`,
        )
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(200);
      expect(byAssignedRes.body.items.map((i: { id: string }) => i.id)).toEqual(
        [a1.id],
      );

      // ?unassigned=true
      const unassignedTrueRes = await http()
        .get('/api/assets?unassigned=true')
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(200);
      expect(
        unassignedTrueRes.body.items.map((i: { id: string }) => i.id),
      ).toEqual([a3.id, a2.id]);

      // ?unassigned=false (verificando explícitamente transformación estricta)
      const unassignedFalseRes = await http()
        .get('/api/assets?unassigned=false')
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(200);
      expect(
        unassignedFalseRes.body.items.map((i: { id: string }) => i.id),
      ).toEqual([a1.id]);

      // Valores inválidos para unassigned y combinación con assignedUserId -> 400
      await http()
        .get('/api/assets?unassigned=invalid')
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(400);
      await http()
        .get(`/api/assets?unassigned=true&assignedUserId=${clientUser.id}`)
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(400);

      // search escapado (%, _, \)
      const searchPercent = await http()
        .get('/api/assets?search=100%25')
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(200);
      expect(searchPercent.body.items.map((i: { id: string }) => i.id)).toEqual(
        [a1.id],
      );

      const searchUnderscore = await http()
        .get('/api/assets?search=SN_UNDER')
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(200);
      expect(
        searchUnderscore.body.items.map((i: { id: string }) => i.id),
      ).toEqual([a1.id]);

      const searchBackslash = await http()
        .get('/api/assets?search=%5CDeposito%5C')
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(200);
      expect(
        searchBackslash.body.items.map((i: { id: string }) => i.id),
      ).toEqual([a1.id]);

      // search con solo espacios se ignora
      const clientAdminToken = signAccessToken({
        user: clientAdmin,
        org: clientA,
        role: Role.CLIENT_ADMIN,
      });
      const blankSearch = await http()
        .get('/api/assets?search=%20%20%20')
        .set('Authorization', `Bearer ${clientAdminToken}`)
        .expect(200);
      expect(blankSearch.body.items).toHaveLength(1);
    });
  });

  describe('CLIENT SUSPENDED, PATCH (no-op, RETIRED terminal, auto-desasignación) y DELETE', () => {
    it('CLIENT SUSPENDED permite GET a MSP_* pero rechaza mutaciones con 409', async () => {
      const { msp, mspAdmin } = await setupTenantFixture();
      const suspendedClient = await createDbOrganization({
        name: 'Suspended Org',
        slug: 'suspended-org',
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId: msp.id,
      });
      const asset = await createDbAsset({
        organizationId: suspendedClient.id,
        name: 'Asset In Suspended',
        status: AssetStatus.IN_STOCK,
      });

      const token = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      await http()
        .get(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          organizationId: suspendedClient.id,
          name: 'Blocked Create',
          category: AssetCategory.OTHER,
        })
        .expect(409);

      await http()
        .patch(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Blocked Update' })
        .expect(409);

      await http()
        .delete(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(409);
    });

    it('PATCH maneja inmutabilidad de organizationId, no-op, cambios combinados, auto-desasignación y RETIRED terminal', async () => {
      const { clientA, clientB, clientAdmin, clientUser } =
        await setupTenantFixture();
      const token = signAccessToken({
        user: clientAdmin,
        org: clientA,
        role: Role.CLIENT_ADMIN,
      });

      const asset = await createDbAsset({
        organizationId: clientA.id,
        assignedUserId: null,
        name: 'PC Oficina',
        assetTag: 'PC-10',
        category: AssetCategory.WORKSTATION,
        status: AssetStatus.IN_STOCK,
        brand: 'HP',
        specifications: { cpu: 'i5', ram: 16 },
      });

      // organizationId rechazado por forbidNonWhitelisted (400)
      await http()
        .patch(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ organizationId: clientB.id })
        .expect(400);

      // body vacío o null en campos no anulables -> 400
      await http()
        .patch(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(400);
      await http()
        .patch(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: null })
        .expect(400);

      // no-op: no emite auditoría
      const auditCountBefore = await dataSource.getRepository(AuditLog).count();
      const noOpRes = await http()
        .patch(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: '  PC Oficina  ',
          assetTag: ' pc-10 ',
          specifications: { ram: 16, cpu: 'i5' },
        })
        .expect(200);
      expect(noOpRes.body.name).toBe('PC Oficina');
      expect(await dataSource.getRepository(AuditLog).count()).toBe(
        auditCountBefore,
      );

      // Cambio combinado: datos + status + assignedUserId
      const combinedRes = await http()
        .patch(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          location: 'Escritorio 4',
          brand: '',
          status: AssetStatus.ACTIVE,
          assignedUserId: clientUser.id,
        })
        .expect(200);
      expect(combinedRes.body.brand).toBeNull();
      expect(combinedRes.body.location).toBe('Escritorio 4');
      expect(combinedRes.body.status).toBe(AssetStatus.ACTIVE);
      expect(combinedRes.body.assignedUserId).toBe(clientUser.id);

      const combinedLogs = await dataSource.getRepository(AuditLog).find({
        where: { entityId: asset.id },
      });
      expect(combinedLogs.map((l) => l.action).sort()).toEqual([
        'asset.assigned',
        'asset.status_changed',
        'asset.updated',
      ]);

      // Pasar a IN_STOCK enviando assignedUserId -> 400
      await http()
        .patch(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          status: AssetStatus.IN_STOCK,
          assignedUserId: clientUser.id,
        })
        .expect(400);

      // Pasar a RETIRED omitiendo assignedUserId auto-desasigna y audita status_transition
      const retireRes = await http()
        .patch(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: AssetStatus.RETIRED })
        .expect(200);
      expect(retireRes.body.status).toBe(AssetStatus.RETIRED);
      expect(retireRes.body.assignedUserId).toBeNull();

      const unassignAudit = await dataSource.getRepository(AuditLog).findOne({
        where: { entityId: asset.id, action: 'asset.unassigned' },
      });
      expect(unassignAudit?.metadata).toEqual({
        previousAssignedUserId: clientUser.id,
        reason: 'status_transition',
      });

      // RETIRED es terminal -> 409
      await http()
        .patch(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ status: AssetStatus.ACTIVE })
        .expect(409);
    });

    it('DELETE limpia assignedUserId, fija deletedAt, permite reutilizar assetTag y repetir DELETE/GET da 404 sin cross-tenant audit', async () => {
      const { clientA, clientAdmin, clientUser } = await setupTenantFixture();
      const token = signAccessToken({
        user: clientAdmin,
        org: clientA,
        role: Role.CLIENT_ADMIN,
      });

      const asset = await createDbAsset({
        organizationId: clientA.id,
        assignedUserId: clientUser.id,
        name: 'Laptop Baja',
        assetTag: 'TAG-REUSE',
        category: AssetCategory.LAPTOP,
        status: AssetStatus.IN_MAINTENANCE,
      });

      await http()
        .delete(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(204);

      const dbAsset = await dataSource.getRepository(Asset).findOne({
        where: { id: asset.id },
        withDeleted: true,
      });
      expect(dbAsset?.deletedAt).not.toBeNull();
      expect(dbAsset?.assignedUserId).toBeNull();
      expect(dbAsset?.status).toBe(AssetStatus.IN_MAINTENANCE);

      const deleteAudit = await dataSource.getRepository(AuditLog).findOne({
        where: { action: 'asset.deleted', entityId: asset.id },
      });
      expect(deleteAudit?.metadata).toEqual({
        previousStatus: AssetStatus.IN_MAINTENANCE,
        previousAssignedUserId: clientUser.id,
        category: AssetCategory.LAPTOP,
        assetTag: 'TAG-REUSE',
      });

      // Consultar o repetir DELETE sobre eliminado -> 404 sin auth.cross_tenant_denied
      await http()
        .get(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
      await http()
        .delete(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(404);

      const crossTenantCount = await dataSource.getRepository(AuditLog).count({
        where: { action: 'auth.cross_tenant_denied' },
      });
      expect(crossTenantCount).toBe(0);

      // Reutilizar el mismo assetTag tras baja lógica
      await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Laptop Reemplazo',
          assetTag: 'TAG-REUSE',
          category: AssetCategory.LAPTOP,
        })
        .expect(201);
    });
  });

  describe('Aislamiento cross-tenant', () => {
    it('retorna 404 y audita auth.cross_tenant_denied al acceder a activos u organizaciones de otro tenant', async () => {
      const { clientA, clientB, clientAdmin } = await setupTenantFixture();
      const otherMsp = await createDbOrganization({
        name: 'Otro MSP',
        slug: 'otro-msp',
        type: OrganizationType.MSP,
      });
      const otherClient = await createDbOrganization({
        name: 'Otro Cliente',
        slug: 'otro-cliente',
        type: OrganizationType.CLIENT,
        mspId: otherMsp.id,
      });

      const assetInClientB = await createDbAsset({
        organizationId: clientB.id,
        name: 'Asset Client B',
      });
      const assetInOtherMsp = await createDbAsset({
        organizationId: otherClient.id,
        name: 'Asset Other MSP',
      });

      const clientAToken = signAccessToken({
        user: clientAdmin,
        org: clientA,
        role: Role.CLIENT_ADMIN,
      });

      // Sesión CLIENT intentando operar con organizationId diferente
      await http()
        .post('/api/assets')
        .set('Authorization', `Bearer ${clientAToken}`)
        .send({
          organizationId: clientB.id,
          name: 'Cross Post',
          category: AssetCategory.LAPTOP,
        })
        .expect(404);

      await http()
        .get(`/api/assets?organizationId=${clientB.id}`)
        .set('Authorization', `Bearer ${clientAToken}`)
        .expect(404);

      await http()
        .get(`/api/assets/${assetInClientB.id}`)
        .set('Authorization', `Bearer ${clientAToken}`)
        .expect(404);

      await http()
        .patch(`/api/assets/${assetInOtherMsp.id}`)
        .set('Authorization', `Bearer ${clientAToken}`)
        .send({ name: 'Cross Patch' })
        .expect(404);

      await http()
        .delete(`/api/assets/${assetInClientB.id}`)
        .set('Authorization', `Bearer ${clientAToken}`)
        .expect(404);

      const crossTenantLogs = await dataSource.getRepository(AuditLog).find({
        where: { action: 'auth.cross_tenant_denied' },
      });
      expect(crossTenantLogs).toHaveLength(5);
    });
  });

  describe('Integración transaccional con UsersService y OrganizationsService', () => {
    it('desactivar membership en CLIENT desasigna activos sin alterar status y audita asset.unassigned', async () => {
      const { clientA, clientAdmin, clientUser } = await setupTenantFixture();
      const activeAsset = await createDbAsset({
        organizationId: clientA.id,
        assignedUserId: clientUser.id,
        name: 'Laptop Activa',
        status: AssetStatus.ACTIVE,
      });
      const maintAsset = await createDbAsset({
        organizationId: clientA.id,
        assignedUserId: clientUser.id,
        name: 'Laptop Mantenimiento',
        status: AssetStatus.IN_MAINTENANCE,
      });

      const token = signAccessToken({
        user: clientAdmin,
        org: clientA,
        role: Role.CLIENT_ADMIN,
      });

      await http()
        .patch(`/api/users/${clientUser.id}/membership`)
        .set('Authorization', `Bearer ${token}`)
        .send({ isActive: false })
        .expect(200);

      const reloaded = await dataSource.getRepository(Asset).find({
        where: [{ id: activeAsset.id }, { id: maintAsset.id }],
      });
      expect(reloaded).toHaveLength(2);
      for (const item of reloaded) {
        expect(item.assignedUserId).toBeNull();
      }
      expect(reloaded.find((i) => i.id === activeAsset.id)?.status).toBe(
        AssetStatus.ACTIVE,
      );
      expect(reloaded.find((i) => i.id === maintAsset.id)?.status).toBe(
        AssetStatus.IN_MAINTENANCE,
      );

      const unassignAudits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'asset.unassigned' },
      });
      expect(unassignAudits).toHaveLength(2);
      for (const audit of unassignAudits) {
        expect(audit.organizationId).toBe(clientA.id);
        expect(audit.metadata).toEqual({
          previousAssignedUserId: clientUser.id,
          reason: 'membership_deactivated',
        });
      }
    });

    it('eliminar usuario (DELETE /api/users/:id) desasigna activos en ámbito sin alterar status y audita asset.unassigned', async () => {
      const { msp, clientA, clientB, mspAdmin, clientUser } =
        await setupTenantFixture();
      await createDbMembership({
        userId: clientUser.id,
        organizationId: clientB.id,
        role: Role.CLIENT_USER,
      });

      const assetA = await createDbAsset({
        organizationId: clientA.id,
        assignedUserId: clientUser.id,
        name: 'Asset A',
        status: AssetStatus.ACTIVE,
      });
      const assetB = await createDbAsset({
        organizationId: clientB.id,
        assignedUserId: clientUser.id,
        name: 'Asset B',
        status: AssetStatus.IN_MAINTENANCE,
      });

      const mspToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      await http()
        .delete(`/api/users/${clientUser.id}?organizationId=${clientA.id}`)
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(204);

      const reloaded = await dataSource.getRepository(Asset).find({
        where: [{ id: assetA.id }, { id: assetB.id }],
      });
      expect(reloaded.every((a) => a.assignedUserId === null)).toBe(true);
      expect(reloaded.find((a) => a.id === assetA.id)?.status).toBe(
        AssetStatus.ACTIVE,
      );
      expect(reloaded.find((a) => a.id === assetB.id)?.status).toBe(
        AssetStatus.IN_MAINTENANCE,
      );

      const unassignAudits = await dataSource.getRepository(AuditLog).find({
        where: { action: 'asset.unassigned' },
      });
      expect(unassignAudits).toHaveLength(2);
      for (const audit of unassignAudits) {
        expect(audit.metadata).toEqual({
          previousAssignedUserId: clientUser.id,
          reason: 'user_deleted',
        });
      }
    });

    it('DELETE /api/organizations/:id rechaza con 409 si la CLIENT o MSP conserva activos no eliminados y permite baja tras eliminarlos', async () => {
      const { msp, clientA, mspAdmin, platformAdmin } =
        await setupTenantFixture();

      // Desactivamos memberships en clientB (no tiene) y creamos una client limpia con 1 activo sin asignar
      const clientWithAsset = await createDbOrganization({
        name: 'Cliente Con Activo',
        slug: 'cliente-con-activo',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
      });
      const asset = await createDbAsset({
        organizationId: clientWithAsset.id,
        name: 'Servidor Sin Asignar',
        status: AssetStatus.IN_STOCK,
      });

      const mspToken = signAccessToken({
        user: mspAdmin,
        org: msp,
        role: Role.MSP_ADMIN,
      });

      const deleteClientConflict = await http()
        .delete(`/api/organizations/${clientWithAsset.id}`)
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(409);
      expect(deleteClientConflict.body.message).toBe(
        'No se puede eliminar la organización porque tiene activos de inventario no eliminados',
      );

      // Baja lógica del activo habilita la eliminación de la CLIENT
      await http()
        .delete(`/api/assets/${asset.id}`)
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(204);

      await http()
        .delete(`/api/organizations/${clientWithAsset.id}`)
        .set('Authorization', `Bearer ${mspToken}`)
        .expect(204);

      // Además verificamos modo PLATFORM sobre MSP con CLIENT previamente eliminada que aún conserva activo no eliminado
      const deletedClientWithAsset = await createDbOrganization({
        name: 'Cliente Eliminada Con Activo',
        slug: 'cliente-eliminada-con-activo',
        type: OrganizationType.CLIENT,
        mspId: msp.id,
        deletedAt: new Date(),
      });
      await createDbAsset({
        organizationId: deletedClientWithAsset.id,
        name: 'Activo Residual',
        status: AssetStatus.IN_STOCK,
      });

      // Eliminamos clientA, clientB y memberships activas de msp para aislar la precondición de activos
      await dataSource.getRepository(Organization).softDelete([clientA.id]);
      await dataSource
        .getRepository(Membership)
        .update({ organizationId: msp.id }, { isActive: false });
      await dataSource
        .getRepository(Membership)
        .update({ organizationId: clientA.id }, { isActive: false });

      const emptyMsp = await createDbOrganization({
        name: 'MSP Con Hija Eliminada y Activo',
        slug: 'msp-hija-activo',
        type: OrganizationType.MSP,
      });
      const emptyMspDeletedChild = await createDbOrganization({
        name: 'Hija Eliminada',
        slug: 'hija-eliminada',
        type: OrganizationType.CLIENT,
        mspId: emptyMsp.id,
        deletedAt: new Date(),
      });
      await createDbAsset({
        organizationId: emptyMspDeletedChild.id,
        name: 'Activo Huerfano',
        status: AssetStatus.IN_STOCK,
      });

      const platformToken = signAccessToken({ user: platformAdmin });
      const deleteMspConflict = await http()
        .delete(`/api/organizations/${emptyMsp.id}`)
        .set('Authorization', `Bearer ${platformToken}`)
        .expect(409);
      expect(deleteMspConflict.body.message).toBe(
        'No se puede eliminar la organización porque tiene activos de inventario no eliminados',
      );
    });
  });
});
