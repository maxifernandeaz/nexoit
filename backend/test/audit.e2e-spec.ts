import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import path from 'node:path';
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
import { Membership } from '../src/database/entities/membership.entity.js';
import { Organization } from '../src/database/entities/organization.entity.js';
import { User } from '../src/database/entities/user.entity.js';
import type {
  AuditLogListResponseDto,
  AuditLogResponseDto,
} from '../src/modules/audit/dto/audit-log-response.dto.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import { truncateAll } from './helpers/test-db.js';

describe('Audit Endpoints (e2e)', () => {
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

  function getAuditLogs(query?: string) {
    const url = query ? `/api/audit-logs?${query}` : '/api/audit-logs';
    return request(app.getHttpServer()).get(url);
  }

  function getAuditLogById(id: string) {
    return request(app.getHttpServer()).get(`/api/audit-logs/${id}`);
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
        fullName: params.fullName ?? 'Usuario Prueba',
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

  async function createDbAuditLog(params: {
    id?: string;
    actorUserId?: string | null;
    organizationId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown> | null;
    ipAddress?: string | null;
    userAgent?: string | null;
    createdAt?: Date;
  }): Promise<AuditLog> {
    const repo = dataSource.getRepository(AuditLog);
    const id = params.id ?? randomUUID();
    const createdAt = params.createdAt ?? new Date();
    return repo.save(
      repo.create({
        id,
        actorUserId: params.actorUserId ?? null,
        organizationId: params.organizationId ?? null,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId ?? null,
        metadata: params.metadata ?? null,
        ipAddress: params.ipAddress ?? null,
        userAgent: params.userAgent ?? null,
        createdAt,
      }),
    );
  }

  function signAccessToken(params: {
    user: User;
    org: Organization | null;
    role: Role | null;
  }): string {
    return tokenService.generateAccessToken({
      userId: params.user.id,
      orgId: params.org ? params.org.id : null,
      mspId: params.org
        ? params.org.type === OrganizationType.MSP
          ? params.org.id
          : params.org.mspId
        : null,
      role: params.role,
      platformRole: params.user.platformRole,
      sessionVersion: params.user.sessionVersion,
    });
  }

  it('cumple política de pruebas del módulo audit (sin *.controller.spec.ts ni *.dto.spec.ts)', () => {
    const auditDir = path.resolve(process.cwd(), 'src/modules/audit');
    const collectFiles = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const fullPath = path.join(dir, entry.name);
        return entry.isDirectory() ? collectFiles(fullPath) : [fullPath];
      });

    const files = collectFiles(auditDir);
    expect(
      files.some(
        (file) =>
          file.endsWith('.controller.spec.ts') || file.endsWith('.dto.spec.ts'),
      ),
    ).toBe(false);
  });

  it('verifica en pg_indexes los 5 índices de AddAuditLogsQueryIndexes y ausencia de los reemplazados', async () => {
    const rows = (await dataSource.query(
      `
        SELECT indexname, indexdef
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = 'audit_logs'
      `,
    )) as Array<{ indexname: string; indexdef: string }>;

    const indexNames = new Set(rows.map((r) => r.indexname));
    expect(indexNames.has('idx_audit_logs_org_created_id')).toBe(true);
    expect(indexNames.has('idx_audit_logs_created_id')).toBe(true);
    expect(indexNames.has('idx_audit_logs_action_created_id')).toBe(true);
    expect(indexNames.has('idx_audit_logs_entity_created_id')).toBe(true);
    expect(indexNames.has('idx_audit_logs_actor_created_id')).toBe(true);

    expect(indexNames.has('idx_audit_logs_organization_id_created_at')).toBe(
      false,
    );
    expect(indexNames.has('idx_audit_logs_actor_user_id_created_at')).toBe(
      false,
    );

    const orgIdx = rows.find(
      (r) => r.indexname === 'idx_audit_logs_org_created_id',
    );
    expect(orgIdx?.indexdef).toContain('created_at DESC');
    expect(orgIdx?.indexdef).toContain('id DESC');
  });

  it('responde 401 sin token y 403 para PLATFORM_ADMIN, MSP_TECHNICIAN y CLIENT_USER', async () => {
    const randomId = randomUUID();
    await getAuditLogs().expect(401);
    await getAuditLogById(randomId).expect(401);

    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const client = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });

    const platformAdmin = await createDbUser({
      email: 'platform@nexoit.test',
      platformRole: Role.PLATFORM_ADMIN,
    });
    const mspTech = await createDbUser({ email: 'tech@msp.test' });
    const clientUser = await createDbUser({ email: 'user@client.test' });

    await createDbMembership({
      userId: mspTech.id,
      organizationId: msp.id,
      role: Role.MSP_TECHNICIAN,
    });
    await createDbMembership({
      userId: clientUser.id,
      organizationId: client.id,
      role: Role.CLIENT_USER,
    });

    const logInClient = await createDbAuditLog({
      organizationId: client.id,
      actorUserId: clientUser.id,
      action: 'ticket.created',
      entityType: 'Ticket',
      entityId: randomUUID(),
    });

    const platformToken = signAccessToken({
      user: platformAdmin,
      org: null,
      role: null,
    });
    const mspTechToken = signAccessToken({
      user: mspTech,
      org: msp,
      role: Role.MSP_TECHNICIAN,
    });
    const mspTechInClientToken = signAccessToken({
      user: mspTech,
      org: client,
      role: Role.MSP_TECHNICIAN,
    });
    const clientUserToken = signAccessToken({
      user: clientUser,
      org: client,
      role: Role.CLIENT_USER,
    });

    for (const token of [
      platformToken,
      mspTechToken,
      mspTechInClientToken,
      clientUserToken,
    ]) {
      await getAuditLogs().set('Authorization', `Bearer ${token}`).expect(403);
      await getAuditLogById(logInClient.id)
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
    }

    const crossTenantAudits = await dataSource.getRepository(AuditLog).find({
      where: { action: 'auth.cross_tenant_denied' },
    });
    expect(crossTenantAudits).toHaveLength(0);
  });

  it('MSP_ADMIN en sesión MSP ve agregados de su MSP y todas sus CLIENT (ACTIVE, SUSPENDED y eliminadas), excluye organization_id IS NULL y otros tenants', async () => {
    const mspA = await createDbOrganization({
      name: 'MSP Alpha',
      type: OrganizationType.MSP,
    });
    const clientActive = await createDbOrganization({
      name: 'Cliente Activo',
      type: OrganizationType.CLIENT,
      status: OrganizationStatus.ACTIVE,
      mspId: mspA.id,
    });
    const clientSuspended = await createDbOrganization({
      name: 'Cliente Suspendido',
      type: OrganizationType.CLIENT,
      status: OrganizationStatus.SUSPENDED,
      mspId: mspA.id,
    });
    const clientDeleted = await createDbOrganization({
      name: 'Cliente Eliminado',
      type: OrganizationType.CLIENT,
      status: OrganizationStatus.ACTIVE,
      mspId: mspA.id,
      deletedAt: new Date('2026-11-28T00:00:00.000Z'),
    });

    const mspB = await createDbOrganization({
      name: 'MSP Beta',
      type: OrganizationType.MSP,
    });
    const otherClient = await createDbOrganization({
      name: 'Cliente Ajeno',
      type: OrganizationType.CLIENT,
      mspId: mspB.id,
    });

    const mspAdmin = await createDbUser({
      email: 'admin@alpha.test',
      fullName: 'Admin Alpha',
    });
    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: mspA.id,
      role: Role.MSP_ADMIN,
    });

    const baseTime = new Date('2026-11-29T10:00:00.000Z').getTime();

    const logMsp = await createDbAuditLog({
      organizationId: mspA.id,
      actorUserId: mspAdmin.id,
      action: 'organization.created',
      entityType: 'Organization',
      entityId: clientActive.id,
      ipAddress: '198.51.100.1',
      userAgent: 'AlphaBrowser/1.0',
      createdAt: new Date(baseTime + 1000),
    });
    const logClientActive = await createDbAuditLog({
      organizationId: clientActive.id,
      actorUserId: mspAdmin.id,
      action: 'asset.created',
      entityType: 'Asset',
      entityId: randomUUID(),
      createdAt: new Date(baseTime + 2000),
    });
    const logClientSuspended = await createDbAuditLog({
      organizationId: clientSuspended.id,
      actorUserId: mspAdmin.id,
      action: 'organization.suspended',
      entityType: 'Organization',
      entityId: clientSuspended.id,
      createdAt: new Date(baseTime + 3000),
    });
    const logClientDeleted = await createDbAuditLog({
      organizationId: clientDeleted.id,
      actorUserId: mspAdmin.id,
      action: 'organization.deleted',
      entityType: 'Organization',
      entityId: clientDeleted.id,
      createdAt: new Date(baseTime + 4000),
    });

    // Eventos globales (organization_id IS NULL) que JAMÁS deben aparecer
    const globalLoginFailed = await createDbAuditLog({
      organizationId: null,
      actorUserId: null,
      action: 'auth.login_failed',
      entityType: 'User',
      metadata: { emailHash: 'abc', reason: 'invalid_credentials' },
      createdAt: new Date(baseTime + 5000),
    });
    const globalLoginSucceeded = await createDbAuditLog({
      organizationId: null,
      actorUserId: mspAdmin.id,
      action: 'auth.login_succeeded',
      entityType: 'User',
      entityId: mspAdmin.id,
      createdAt: new Date(baseTime + 6000),
    });
    const globalRefreshReused = await createDbAuditLog({
      organizationId: null,
      actorUserId: mspAdmin.id,
      action: 'auth.refresh_reused',
      entityType: 'RefreshToken',
      metadata: { familyId: 'fam-global' },
      createdAt: new Date(baseTime + 7000),
    });
    const globalCrossTenant = await createDbAuditLog({
      organizationId: null,
      actorUserId: mspAdmin.id,
      action: 'auth.cross_tenant_denied',
      entityType: 'Organization',
      metadata: { attemptedOrganizationId: mspB.id },
      createdAt: new Date(baseTime + 8000),
    });

    // Evento de otro MSP
    const logOtherTenant = await createDbAuditLog({
      organizationId: otherClient.id,
      action: 'ticket.created',
      entityType: 'Ticket',
      createdAt: new Date(baseTime + 9000),
    });

    const token = signAccessToken({
      user: mspAdmin,
      org: mspA,
      role: Role.MSP_ADMIN,
    });

    const res = await getAuditLogs()
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const body = res.body as AuditLogListResponseDto;

    expect(body.meta.total).toBe(4);
    expect(body.items.map((item) => item.id)).toEqual([
      logClientDeleted.id,
      logClientSuspended.id,
      logClientActive.id,
      logMsp.id,
    ]);

    const deletedItem = body.items[0];
    expect(deletedItem?.organization).toEqual({
      id: clientDeleted.id,
      name: 'Cliente Eliminado',
      slug: clientDeleted.slug,
      type: OrganizationType.CLIENT,
      status: OrganizationStatus.ACTIVE,
      isDeleted: true,
    });

    expect(body.items[3]?.ipAddress).toBe('198.51.100.1');
    expect(body.items[3]?.userAgent).toBe('AlphaBrowser/1.0');

    // Filtro por ?organizationId válido (propia MSP y CLIENT eliminada)
    const mspOnlyRes = await getAuditLogs(`organizationId=${mspA.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect((mspOnlyRes.body as AuditLogListResponseDto).meta.total).toBe(1);
    expect((mspOnlyRes.body as AuditLogListResponseDto).items[0]?.id).toBe(
      logMsp.id,
    );

    const deletedClientRes = await getAuditLogs(
      `organizationId=${clientDeleted.id}`,
    )
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect((deletedClientRes.body as AuditLogListResponseDto).meta.total).toBe(
      1,
    );
    expect(
      (deletedClientRes.body as AuditLogListResponseDto).items[0]?.id,
    ).toBe(logClientDeleted.id);

    // Verificar no recursión de auditoría tras lecturas exitosas
    const countBeforeErrorChecks = await dataSource
      .getRepository(AuditLog)
      .count();

    // UUID inexistente en ?organizationId -> 404 sin auth.cross_tenant_denied
    await getAuditLogs(`organizationId=${randomUUID()}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
    expect(await dataSource.getRepository(AuditLog).count()).toBe(
      countBeforeErrorChecks,
    );

    // ?organizationId de otra MSP -> 404 + auth.cross_tenant_denied
    await getAuditLogs(`organizationId=${otherClient.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(404);

    // :id de otro tenant y :id con organization_id IS NULL -> 404 + auth.cross_tenant_denied
    await getAuditLogById(logOtherTenant.id)
      .set('Authorization', `Bearer ${token}`)
      .expect(404);

    for (const globalLog of [
      globalLoginFailed,
      globalLoginSucceeded,
      globalRefreshReused,
      globalCrossTenant,
    ]) {
      await getAuditLogById(globalLog.id)
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    }

    const recordedDenials = await dataSource.getRepository(AuditLog).find({
      where: { action: 'auth.cross_tenant_denied', organizationId: mspA.id },
    });
    expect(recordedDenials).toHaveLength(6);
  });

  it('en sesión CLIENT acota a auth.orgId, controla PII/red y oculta comentarios internos únicamente a CLIENT_ADMIN', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const clientA = await createDbOrganization({
      name: 'Cliente A',
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const clientB = await createDbOrganization({
      name: 'Cliente B',
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });

    const mspAdmin = await createDbUser({
      email: 'mspadmin@nexoit.test',
      fullName: 'MSP Admin',
    });
    const clientAdmin = await createDbUser({
      email: 'clientadmin@clienta.test',
      fullName: 'Client Admin',
    });

    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });
    await createDbMembership({
      userId: clientAdmin.id,
      organizationId: clientA.id,
      role: Role.CLIENT_ADMIN,
    });

    const t0 = new Date('2026-11-29T12:00:00.000Z').getTime();

    const mspEvent = await createDbAuditLog({
      organizationId: msp.id,
      actorUserId: mspAdmin.id,
      action: 'organization.updated',
      entityType: 'Organization',
      entityId: msp.id,
      createdAt: new Date(t0 + 1000),
    });
    const siblingEvent = await createDbAuditLog({
      organizationId: clientB.id,
      actorUserId: mspAdmin.id,
      action: 'ticket.created',
      entityType: 'Ticket',
      entityId: randomUUID(),
      createdAt: new Date(t0 + 2000),
    });

    const userDeletedEvent = await createDbAuditLog({
      organizationId: clientA.id,
      actorUserId: clientAdmin.id,
      action: 'user.deleted',
      entityType: 'User',
      entityId: randomUUID(),
      metadata: {
        email: 'juan.perez@clientea.com',
        emailHash: 'sha256-juan',
        sessionVersion: 2,
      },
      ipAddress: '203.0.113.44',
      userAgent: 'Mozilla/5.0 ClientCheck',
      createdAt: new Date(t0 + 3000),
    });

    const publicCommentEvent = await createDbAuditLog({
      organizationId: clientA.id,
      actorUserId: mspAdmin.id,
      action: 'ticket.comment_added',
      entityType: 'Ticket',
      entityId: randomUUID(),
      metadata: {
        code: 'TKT-0001',
        commentId: randomUUID(),
        isInternal: false,
      },
      ipAddress: '198.51.100.9',
      userAgent: 'MSPConsole/2.0',
      createdAt: new Date(t0 + 4000),
    });

    const internalCommentEvent = await createDbAuditLog({
      organizationId: clientA.id,
      actorUserId: mspAdmin.id,
      action: 'ticket.comment_added',
      entityType: 'Ticket',
      entityId: randomUUID(),
      metadata: {
        code: 'TKT-0001',
        commentId: randomUUID(),
        isInternal: true,
      },
      ipAddress: '198.51.100.9',
      userAgent: 'MSPConsole/2.0',
      createdAt: new Date(t0 + 5000),
    });

    const clientAdminToken = signAccessToken({
      user: clientAdmin,
      org: clientA,
      role: Role.CLIENT_ADMIN,
    });
    const mspAdminInClientToken = signAccessToken({
      user: mspAdmin,
      org: clientA,
      role: Role.MSP_ADMIN,
    });

    // 1. CLIENT_ADMIN: solo ve userDeletedEvent y publicCommentEvent (sin internalCommentEvent)
    const clientListRes = await getAuditLogs(`organizationId=${clientA.id}`)
      .set('Authorization', `Bearer ${clientAdminToken}`)
      .expect(200);
    const clientList = clientListRes.body as AuditLogListResponseDto;
    expect(clientList.meta.total).toBe(2);
    expect(clientList.items.map((item) => item.id)).toEqual([
      publicCommentEvent.id,
      userDeletedEvent.id,
    ]);

    const clientUserDeletedItem = clientList.items[1];
    expect(clientUserDeletedItem?.ipAddress).toBeNull();
    expect(clientUserDeletedItem?.userAgent).toBeNull();
    expect(clientUserDeletedItem?.metadata).toEqual({
      emailHash: 'sha256-juan',
      sessionVersion: 2,
    });

    // CLIENT_ADMIN recibe 404 SIN auth.cross_tenant_denied en :id de comentario interno
    const countBeforeInternalProbe = await dataSource
      .getRepository(AuditLog)
      .count();
    await getAuditLogById(internalCommentEvent.id)
      .set('Authorization', `Bearer ${clientAdminToken}`)
      .expect(404);
    expect(await dataSource.getRepository(AuditLog).count()).toBe(
      countBeforeInternalProbe,
    );

    // CLIENT_ADMIN sí puede consultar el comentario público por :id
    const clientPublicDetail = await getAuditLogById(publicCommentEvent.id)
      .set('Authorization', `Bearer ${clientAdminToken}`)
      .expect(200);
    expect(
      (clientPublicDetail.body as AuditLogResponseDto).ipAddress,
    ).toBeNull();
    expect(
      (clientPublicDetail.body as AuditLogResponseDto).userAgent,
    ).toBeNull();

    // 2. MSP_ADMIN en sesión CLIENT: acotado a clientA, pero SÍ ve comentario interno, IP/UA y email enmascarado
    const mspInClientListRes = await getAuditLogs()
      .set('Authorization', `Bearer ${mspAdminInClientToken}`)
      .expect(200);
    const mspInClientList = mspInClientListRes.body as AuditLogListResponseDto;
    expect(mspInClientList.meta.total).toBe(3);
    expect(mspInClientList.items.map((item) => item.id)).toEqual([
      internalCommentEvent.id,
      publicCommentEvent.id,
      userDeletedEvent.id,
    ]);

    expect(mspInClientList.items[2]?.ipAddress).toBe('203.0.113.44');
    expect(mspInClientList.items[2]?.userAgent).toBe('Mozilla/5.0 ClientCheck');
    expect(mspInClientList.items[2]?.metadata).toEqual({
      email: 'j***@clientea.com',
      emailHash: 'sha256-juan',
      sessionVersion: 2,
    });

    const mspInternalDetail = await getAuditLogById(internalCommentEvent.id)
      .set('Authorization', `Bearer ${mspAdminInClientToken}`)
      .expect(200);
    expect((mspInternalDetail.body as AuditLogResponseDto).id).toBe(
      internalCommentEvent.id,
    );

    // 3. Sesión CLIENT intentando ampliar ámbito con ?organizationId=mspId o siblingClient -> 404 + auth.cross_tenant_denied
    await getAuditLogs(`organizationId=${msp.id}`)
      .set('Authorization', `Bearer ${mspAdminInClientToken}`)
      .expect(404);
    await getAuditLogs(`organizationId=${clientB.id}`)
      .set('Authorization', `Bearer ${clientAdminToken}`)
      .expect(404);
    await getAuditLogById(mspEvent.id)
      .set('Authorization', `Bearer ${mspAdminInClientToken}`)
      .expect(404);
    await getAuditLogById(siblingEvent.id)
      .set('Authorization', `Bearer ${clientAdminToken}`)
      .expect(404);

    const denialLogs = await dataSource.getRepository(AuditLog).find({
      where: { action: 'auth.cross_tenant_denied', organizationId: clientA.id },
    });
    expect(denialLogs).toHaveLength(4);
  });

  it('soporta filtros, actorUserId histórico/sin oráculo, validación estricta de query, paginación y desempate createdAt DESC, id DESC', async () => {
    const msp = await createDbOrganization({ type: OrganizationType.MSP });
    const client = await createDbOrganization({
      type: OrganizationType.CLIENT,
      mspId: msp.id,
    });
    const otherMsp = await createDbOrganization({ type: OrganizationType.MSP });

    const mspAdmin = await createDbUser({
      email: 'admin@msp.test',
      fullName: 'MSP Admin',
    });
    const deletedActor = await createDbUser({
      email: 'hist@client.test',
      fullName: 'Actor Histórico',
      deletedAt: new Date('2026-11-28T00:00:00.000Z'),
    });
    const foreignUser = await createDbUser({
      email: 'foreign@other.test',
      fullName: 'Foreign User',
    });

    await createDbMembership({
      userId: mspAdmin.id,
      organizationId: msp.id,
      role: Role.MSP_ADMIN,
    });
    await createDbMembership({
      userId: foreignUser.id,
      organizationId: otherMsp.id,
      role: Role.MSP_ADMIN,
    });

    const sameTimestamp = new Date('2026-11-15T14:30:00.000Z');
    const idLow = '00000000-0000-4000-8000-000000000001';
    const idHigh = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

    await createDbAuditLog({
      id: idLow,
      organizationId: client.id,
      actorUserId: deletedActor.id,
      action: 'asset.updated',
      entityType: 'Asset',
      entityId: 'asset-legacy-001',
      createdAt: sameTimestamp,
    });
    await createDbAuditLog({
      id: idHigh,
      organizationId: client.id,
      actorUserId: deletedActor.id,
      action: 'asset.updated',
      entityType: 'Asset',
      entityId: 'asset-legacy-002',
      createdAt: sameTimestamp,
    });
    const olderLog = await createDbAuditLog({
      organizationId: client.id,
      actorUserId: mspAdmin.id,
      action: 'ticket.updated',
      entityType: 'Ticket',
      entityId: 'TKT-0099',
      createdAt: new Date('2026-11-01T00:00:00.000Z'),
    });
    await createDbAuditLog({
      organizationId: otherMsp.id,
      actorUserId: foreignUser.id,
      action: 'asset.updated',
      entityType: 'Asset',
      entityId: 'foreign-asset',
      createdAt: sameTimestamp,
    });

    const token = signAccessToken({
      user: mspAdmin,
      org: msp,
      role: Role.MSP_ADMIN,
    });

    // Orden determinístico (createdAt DESC, id DESC) y paginación
    const page1Res = await getAuditLogs('page=1&limit=2')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const page1 = page1Res.body as AuditLogListResponseDto;
    expect(page1.meta).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
    });
    expect(page1.items.map((i) => i.id)).toEqual([idHigh, idLow]);

    const page2Res = await getAuditLogs('page=2&limit=2')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const page2 = page2Res.body as AuditLogListResponseDto;
    expect(page2.items.map((i) => i.id)).toEqual([olderLog.id]);

    // actorUserId histórico (usuario con deleted_at IS NOT NULL)
    const deletedActorRes = await getAuditLogs(
      `actorUserId=${deletedActor.id}&action=${encodeURIComponent(' asset.updated ')}`,
    )
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const deletedActorBody = deletedActorRes.body as AuditLogListResponseDto;
    expect(deletedActorBody.meta.total).toBe(2);
    expect(deletedActorBody.items[0]?.actor).toEqual({
      id: deletedActor.id,
      fullName: 'Actor Histórico',
      isDeleted: true,
    });

    // actorUserId de otro tenant o UUID inexistente -> 200 lista vacía sin oráculo
    for (const nonScopeActorId of [foreignUser.id, randomUUID()]) {
      const emptyRes = await getAuditLogs(`actorUserId=${nonScopeActorId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect((emptyRes.body as AuditLogListResponseDto).items).toEqual([]);
      expect((emptyRes.body as AuditLogListResponseDto).meta.total).toBe(0);
    }

    // entityType + entityId no-UUID + rango from/to con offset ±HH:MM inclusivo
    const entityFiltered = await getAuditLogs(
      `entityType=Ticket&entityId=TKT-0099&from=${encodeURIComponent('2026-10-31T21:00:00-03:00')}&to=${encodeURIComponent('2026-11-01T00:00:00.000Z')}`,
    )
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect((entityFiltered.body as AuditLogListResponseDto).meta.total).toBe(1);
    expect((entityFiltered.body as AuditLogListResponseDto).items[0]?.id).toBe(
      olderLog.id,
    );

    // Validaciones estrictas 400
    const badQueries = [
      'action=',
      'action=%20%20%20',
      'entityType=',
      'entityType=%20%20',
      'entityId=',
      'entityId=%20%20',
      'from=2026-11-29',
      'from=2026-11-29T10:00:00',
      'to=2026-11-29',
      'from=2026-11-10T00:00:00Z&to=2026-11-01T00:00:00Z',
      'from=2026-01-01T00:00:00Z&to=2026-05-01T00:00:00Z',
      'page=0',
      'limit=101',
      'unknownParam=1',
    ];

    for (const badQuery of badQueries) {
      await getAuditLogs(badQuery)
        .set('Authorization', `Bearer ${token}`)
        .expect(400);
    }

    // Detalle con actor y organización dados de baja lógica + 400 UUID inválido + 404 inexistente sin auditoría
    const deletedOrg = await createDbOrganization({
      name: 'Org Baja',
      type: OrganizationType.CLIENT,
      mspId: msp.id,
      deletedAt: new Date('2026-11-28T05:00:00.000Z'),
    });
    const logBothDeleted = await createDbAuditLog({
      organizationId: deletedOrg.id,
      actorUserId: deletedActor.id,
      action: 'organization.deleted',
      entityType: 'Organization',
      entityId: deletedOrg.id,
    });

    const detailBothDeleted = await getAuditLogById(logBothDeleted.id)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const detailDto = detailBothDeleted.body as AuditLogResponseDto;
    expect(detailDto.actor?.isDeleted).toBe(true);
    expect(detailDto.organization?.isDeleted).toBe(true);

    await getAuditLogById('not-a-uuid')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    const totalBeforeMissing = await dataSource.getRepository(AuditLog).count();
    await getAuditLogById(randomUUID())
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
    expect(await dataSource.getRepository(AuditLog).count()).toBe(
      totalBeforeMissing,
    );
  });
});
