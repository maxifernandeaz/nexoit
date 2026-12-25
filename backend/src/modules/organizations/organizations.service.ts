import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import {
  acquireAdvisoryLocks,
  deriveAdvisoryLockKey,
} from '../../common/utils/advisory-lock.util.js';
import { runWithTransactionRetry } from '../../common/utils/transaction-retry.util.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Asset } from '../../database/entities/asset.entity.js';
import { MaintenanceTask } from '../../database/entities/maintenance-task.entity.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { Ticket } from '../../database/entities/ticket.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { SessionService } from '../auth/session.service.js';
import {
  ACCESS_DENIED_MESSAGE,
  CANNOT_DELETE_HAS_ACTIVE_MEMBERSHIPS_MESSAGE,
  CANNOT_DELETE_HAS_ASSETS_MESSAGE,
  CANNOT_DELETE_HAS_CLIENTS_MESSAGE,
  CANNOT_DELETE_HAS_MAINTENANCE_TASKS_MESSAGE,
  CANNOT_DELETE_HAS_TICKETS_MESSAGE,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  escapeLikePattern,
  INVALID_SESSION_MESSAGE,
  MAX_NAME_LENGTH,
  MAX_SLUG_LENGTH,
  MIN_NAME_LENGTH,
  MIN_SLUG_LENGTH,
  NO_CONTROL_CHARACTERS_REGEX,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  SLUG_ALREADY_IN_USE_MESSAGE,
  SLUG_REGEX,
} from './organizations.constants.js';
import {
  isRetryableOrganizationError,
  LockSetChangedError,
} from './organizations.errors.js';
import { OrganizationSessionRevocationService } from './organization-session-revocation.service.js';
import type { CreateOrganizationDto } from './dto/create-organization.dto.js';
import type { ListOrganizationsQueryDto } from './dto/list-organizations-query.dto.js';
import type { OrganizationListResponseDto } from './dto/organization-list-response.dto.js';
import type { OrganizationResponseDto } from './dto/organization-response.dto.js';
import {
  type UpdateOrganizationDto,
  validateUpdateOrganizationPayload,
} from './dto/update-organization.dto.js';

export type OrganizationActor =
  | { mode: 'PLATFORM'; userId: string }
  | { mode: 'MSP'; userId: string; mspId: string };

export type OrganizationRequestContext = {
  ipAddress: string | null;
  userAgent: string | null;
  method?: string;
};

@Injectable()
export class OrganizationsService {
  private readonly logger = new Logger(OrganizationsService.name);

  constructor(
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    private readonly dataSource: DataSource,
    private readonly sessionService: SessionService,
    private readonly auditService: AuditService,
    private readonly sessionRevocationService: OrganizationSessionRevocationService,
  ) {}

  /**
   * Deriva el modo del actor a partir del contexto autenticado y validado.
   * - Modo PLATFORM: PLATFORM_ADMIN sin organización activa ni rol de tenant.
   * - Modo MSP: MSP_ADMIN con su MSP activa seleccionada (orgId === mspId).
   * Cualquier otra combinación recibe HTTP 403.
   */
  deriveActor(authContext?: AuthContext): OrganizationActor {
    if (!authContext) {
      throw new ForbiddenException({
        statusCode: 403,
        message: ACCESS_DENIED_MESSAGE,
      });
    }

    if (
      authContext.platformRole === Role.PLATFORM_ADMIN &&
      authContext.orgId === null &&
      authContext.mspId === null &&
      authContext.role === null
    ) {
      return {
        mode: 'PLATFORM',
        userId: authContext.userId,
      };
    }

    if (
      authContext.platformRole === null &&
      authContext.orgId !== null &&
      authContext.mspId !== null &&
      authContext.orgId === authContext.mspId &&
      authContext.role === Role.MSP_ADMIN
    ) {
      return {
        mode: 'MSP',
        userId: authContext.userId,
        mspId: authContext.mspId,
      };
    }

    throw new ForbiddenException({
      statusCode: 403,
      message: ACCESS_DENIED_MESSAGE,
    });
  }

  /**
   * Resuelve la organización objetivo dentro del ámbito del actor.
   * - Si no existe o está eliminada lógicamente: HTTP 404 (sin auditoría).
   * - Si existe pero queda fuera del ámbito del actor: HTTP 404 + auditoría `auth.cross_tenant_denied`.
   * - Si está dentro de ámbito (incluso si está SUSPENDED): retorna la entidad Organization.
   */
  async resolveTarget(
    actor: OrganizationActor,
    targetId: string,
    context?: OrganizationRequestContext,
    manager?: EntityManager,
  ): Promise<Organization> {
    const repository = manager
      ? manager.getRepository(Organization)
      : this.organizationRepository;

    const target = await repository.findOne({
      where: { id: targetId },
      withDeleted: true,
    });

    if (!target || target.deletedAt !== null) {
      throw new NotFoundException({
        statusCode: 404,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
      });
    }

    const isAllowed = this.isTargetInScope(actor, target);

    if (!isAllowed) {
      await this.recordCrossTenantDenied(actor, target.id, context);
      throw new NotFoundException({
        statusCode: 404,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
      });
    }

    return target;
  }

  /**
   * Comprueba si una organización objetivo se encuentra dentro del ámbito de acceso del actor.
   */
  isTargetInScope(actor: OrganizationActor, target: Organization): boolean {
    if (actor.mode === 'PLATFORM') {
      return target.type === OrganizationType.MSP;
    }

    // Modo MSP
    if (target.type === OrganizationType.MSP) {
      return target.id === actor.mspId;
    }

    if (target.type === OrganizationType.CLIENT) {
      return target.mspId === actor.mspId;
    }

    return false;
  }

  /**
   * Valida que el actor tenga permisos para modificar el ciclo de vida (suspend, reactivate, delete)
   * del objetivo. MSP_ADMIN no puede suspender, reactivar ni eliminar su propia MSP (HTTP 403).
   */
  assertCanManageLifecycle(
    actor: OrganizationActor,
    target: Organization,
  ): void {
    if (actor.mode === 'MSP' && target.id === actor.mspId) {
      throw new ForbiddenException({
        statusCode: 403,
        message: ACCESS_DENIED_MESSAGE,
      });
    }
  }

  /**
   * Lista organizaciones dentro del ámbito de aislamiento del actor con paginación,
   * filtros opcionales y orden determinista (name ASC, id ASC).
   */
  async list(
    actor: OrganizationActor,
    query: ListOrganizationsQueryDto,
  ): Promise<OrganizationListResponseDto> {
    const page = query.page ?? DEFAULT_PAGE;
    const limit = query.limit ?? DEFAULT_LIMIT;
    const skip = (page - 1) * limit;

    const qb = this.organizationRepository
      .createQueryBuilder('org')
      .where('org.deletedAt IS NULL');

    if (actor.mode === 'PLATFORM') {
      qb.andWhere('org.type = :mspType', {
        mspType: OrganizationType.MSP,
      });
    } else {
      qb.andWhere(
        '((org.id = :mspId AND org.type = :mspType) OR (org.type = :clientType AND org.mspId = :mspId))',
        {
          mspId: actor.mspId,
          mspType: OrganizationType.MSP,
          clientType: OrganizationType.CLIENT,
        },
      );
    }

    if (query.status) {
      qb.andWhere('org.status = :status', { status: query.status });
    }

    if (query.search) {
      const escaped = escapeLikePattern(query.search);
      qb.andWhere(
        "(org.name ILIKE :searchPattern ESCAPE '\\' OR org.slug ILIKE :searchPattern ESCAPE '\\')",
        { searchPattern: `%${escaped}%` },
      );
    }

    qb.orderBy('org.name', 'ASC').addOrderBy('org.id', 'ASC');
    qb.skip(skip).take(limit);

    const [items, total] = await qb.getManyAndCount();
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return {
      items: items.map((org) => this.toResponseDto(org)),
      meta: {
        page,
        limit,
        total,
        totalPages,
      },
    };
  }

  /**
   * Crea una nueva organización MSP (en modo PLATFORM) o CLIENT (en modo MSP).
   * `type` y `mspId` se derivan exclusivamente del actor; `status` inicia en ACTIVE.
   * La persistencia y el evento de auditoría `organization.created` se confirman atómicamente.
   */
  async create(
    actor: OrganizationActor,
    dto: CreateOrganizationDto,
    sessionVersion: number,
    context?: OrganizationRequestContext,
  ): Promise<OrganizationResponseDto> {
    const name = this.normalizeAndValidateName(dto.name);
    const slug = this.normalizeAndValidateSlug(dto.slug);

    if (actor.mode === 'PLATFORM') {
      await this.revalidatePlatformActor(actor.userId, sessionVersion);

      const created = await runWithTransactionRetry(
        () =>
          this.dataSource.transaction('READ COMMITTED', async (manager) => {
            return await this.persistOrganizationWithAudit(
              manager,
              actor,
              {
                name,
                slug,
                type: OrganizationType.MSP,
                mspId: null,
              },
              context,
            );
          }),
        { isRetryable: isRetryableOrganizationError },
      );

      return this.toResponseDto(created);
    }

    const created = await runWithTransactionRetry(
      () =>
        this.dataSource.transaction('READ COMMITTED', async (manager) => {
          await acquireAdvisoryLocks(manager, [`org:${actor.mspId}`]);
          await this.revalidateMspActor(actor.userId, actor.mspId, manager);

          return await this.persistOrganizationWithAudit(
            manager,
            actor,
            {
              name,
              slug,
              type: OrganizationType.CLIENT,
              mspId: actor.mspId,
            },
            context,
          );
        }),
      { isRetryable: isRetryableOrganizationError },
    );

    return this.toResponseDto(created);
  }

  /**
   * Actualiza los campos editables (`name`, `slug`) de una organización dentro del ámbito del actor.
   * - Rechaza body vacío y valores `null` con HTTP 400.
   * - No modifica ni audita si los valores enviados son idénticos a los actuales (no-op).
   * - Adquiere advisory locks (`org:<targetId>` y, en modo MSP, `org:<mspId>`) antes de revalidar y mutar.
   */
  async update(
    actor: OrganizationActor,
    targetId: string,
    dto: UpdateOrganizationDto,
    sessionVersion: number,
    context?: OrganizationRequestContext,
  ): Promise<OrganizationResponseDto> {
    validateUpdateOrganizationPayload(dto);

    const nextName =
      dto.name !== undefined
        ? this.normalizeAndValidateName(dto.name)
        : undefined;
    const nextSlug =
      dto.slug !== undefined
        ? this.normalizeAndValidateSlug(dto.slug)
        : undefined;

    if (actor.mode === 'PLATFORM') {
      await this.revalidatePlatformActor(actor.userId, sessionVersion);
    }

    const updated = await runWithTransactionRetry(
      () =>
        this.dataSource.transaction('READ COMMITTED', async (manager) => {
          const lockResources =
            actor.mode === 'PLATFORM'
              ? [`org:${targetId}`]
              : [`org:${actor.mspId}`, `org:${targetId}`];

          await acquireAdvisoryLocks(manager, lockResources);

          if (actor.mode === 'MSP') {
            await this.revalidateMspActor(actor.userId, actor.mspId, manager);
          }

          const target = await this.resolveTarget(
            actor,
            targetId,
            context,
            manager,
          );

          const nameChanged =
            nextName !== undefined && nextName !== target.name;
          const slugChanged =
            nextSlug !== undefined && nextSlug !== target.slug;

          if (!nameChanged && !slugChanged) {
            return target;
          }

          const orgRepo = manager.getRepository(Organization);

          if (slugChanged) {
            const existingWithSlug = await orgRepo.findOne({
              where: {
                slug: nextSlug,
                id: Not(target.id),
              },
              withDeleted: true,
            });

            if (existingWithSlug) {
              throw new ConflictException({
                statusCode: 409,
                message: SLUG_ALREADY_IN_USE_MESSAGE,
              });
            }
          }

          const previousName = target.name;
          const previousSlug = target.slug;
          const changedFields: Array<'name' | 'slug'> = [];

          if (nameChanged) {
            target.name = nextName;
            changedFields.push('name');
          }

          if (slugChanged) {
            target.slug = nextSlug;
            changedFields.push('slug');
          }

          let saved: Organization;
          try {
            saved = await orgRepo.save(target);
          } catch (error: unknown) {
            if (this.isSlugUniqueViolation(error)) {
              throw new ConflictException({
                statusCode: 409,
                message: SLUG_ALREADY_IN_USE_MESSAGE,
              });
            }
            throw error;
          }

          await this.auditService.record(
            {
              action: 'organization.updated',
              entityType: 'Organization',
              entityId: saved.id,
              actorUserId: actor.userId,
              organizationId: saved.id,
              metadata: {
                changedFields,
                previousName,
                previousSlug,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );

          return saved;
        }),
      { isRetryable: isRetryableOrganizationError },
    );

    return this.toResponseDto(updated);
  }

  /**
   * Suspende una organización MSP (modo PLATFORM) o CLIENT (modo MSP).
   * - Idempotente: si ya está SUSPENDED, retorna 200 sin revocar ni auditar de nuevo.
   * - MSP_ADMIN sobre su propia MSP recibe HTTP 403 (`assertCanManageLifecycle`).
   * - Adquiere locks dinámicos ordenados y verifica estrictamente claves requeridas vs adquiridas
   *   lanzando `LockSetChangedError` si aparecen nuevas organizaciones hijas o usuarios activos.
   */
  async suspend(
    actor: OrganizationActor,
    targetId: string,
    sessionVersion: number,
    context?: OrganizationRequestContext,
  ): Promise<OrganizationResponseDto> {
    if (actor.mode === 'PLATFORM') {
      await this.revalidatePlatformActor(actor.userId, sessionVersion);

      const suspendedMsp = await runWithTransactionRetry(
        () =>
          this.dataSource.transaction('READ COMMITTED', async (manager) => {
            const initialClients = await this.getMspClientsIncludingDeleted(
              manager,
              targetId,
            );
            const initialOrgIds = [
              targetId,
              ...initialClients.map((client) => client.id),
            ];
            const initialUserIds = await this.getActiveMembershipUserIdsForOrgs(
              manager,
              initialOrgIds,
            );

            const lockResources = [
              ...initialOrgIds.map((id) => `org:${id}`),
              ...initialUserIds.map((userId) => `user:${userId}`),
            ];

            const acquiredKeys = await acquireAdvisoryLocks(
              manager,
              lockResources,
            );
            const acquiredKeySet = new Set(acquiredKeys);

            const target = await this.resolveTarget(
              actor,
              targetId,
              context,
              manager,
            );

            const reloadedClients = await this.getMspClientsIncludingDeleted(
              manager,
              target.id,
            );
            const reloadedOrgIds = [
              target.id,
              ...reloadedClients.map((client) => client.id),
            ];
            const reloadedUserIds =
              await this.getActiveMembershipUserIdsForOrgs(
                manager,
                reloadedOrgIds,
              );

            const requiredLockResources = [
              ...reloadedOrgIds.map((id) => `org:${id}`),
              ...reloadedUserIds.map((userId) => `user:${userId}`),
            ];
            this.assertAllLockKeysAcquired(
              requiredLockResources,
              acquiredKeySet,
            );

            if (target.status === OrganizationStatus.SUSPENDED) {
              return target;
            }

            const previousStatus = target.status;
            target.status = OrganizationStatus.SUSPENDED;
            const saved = await manager
              .getRepository(Organization)
              .save(target);

            const { revokedTenantSessions, revokedPendingSessions } =
              await this.sessionRevocationService.revokeForSuspension(
                manager,
                reloadedOrgIds,
                reloadedUserIds,
              );

            await this.auditService.record(
              {
                action: 'organization.suspended',
                entityType: 'Organization',
                entityId: saved.id,
                actorUserId: actor.userId,
                organizationId: saved.id,
                metadata: {
                  previousStatus,
                  affectedClients: reloadedClients.length,
                  revokedTenantSessions,
                  revokedPendingSessions,
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );

            return saved;
          }),
        { isRetryable: isRetryableOrganizationError },
      );

      return this.toResponseDto(suspendedMsp);
    }

    const mspActor = actor as Extract<OrganizationActor, { mode: 'MSP' }>;

    const suspended = await runWithTransactionRetry(
      () =>
        this.dataSource.transaction('READ COMMITTED', async (manager) => {
          const initialUserIds = await this.getActiveMembershipUserIdsForOrgs(
            manager,
            [targetId],
          );
          const lockResources = [
            `org:${mspActor.mspId}`,
            `org:${targetId}`,
            ...initialUserIds.map((userId) => `user:${userId}`),
          ];

          const acquiredKeys = await acquireAdvisoryLocks(
            manager,
            lockResources,
          );
          const acquiredKeySet = new Set(acquiredKeys);

          await this.revalidateMspActor(
            mspActor.userId,
            mspActor.mspId,
            manager,
          );

          const target = await this.resolveTarget(
            mspActor,
            targetId,
            context,
            manager,
          );

          this.assertCanManageLifecycle(mspActor, target);

          const releadUserIds = await this.getActiveMembershipUserIdsForOrgs(
            manager,
            [target.id],
          );
          this.assertAllLockKeysAcquired(
            releadUserIds.map((userId) => `user:${userId}`),
            acquiredKeySet,
          );

          if (target.status === OrganizationStatus.SUSPENDED) {
            return target;
          }

          const previousStatus = target.status;
          target.status = OrganizationStatus.SUSPENDED;
          const saved = await manager.getRepository(Organization).save(target);

          const { revokedTenantSessions, revokedPendingSessions } =
            await this.sessionRevocationService.revokeForSuspension(
              manager,
              [saved.id],
              releadUserIds,
            );

          await this.auditService.record(
            {
              action: 'organization.suspended',
              entityType: 'Organization',
              entityId: saved.id,
              actorUserId: mspActor.userId,
              organizationId: saved.id,
              metadata: {
                previousStatus,
                affectedClients: 0,
                revokedTenantSessions,
                revokedPendingSessions,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );

          return saved;
        }),
      { isRetryable: isRetryableOrganizationError },
    );

    return this.toResponseDto(suspended);
  }

  /**
   * Reactiva una organización MSP (modo PLATFORM) o CLIENT (modo MSP).
   * - Idempotente: si ya está ACTIVE, retorna 200 sin mutar ni auditar.
   * - MSP_ADMIN sobre su propia MSP recibe HTTP 403 (`assertCanManageLifecycle`).
   * - No revoca sesiones, no revive familias revocadas ni reactiva CLIENTs en cascada.
   */
  async reactivate(
    actor: OrganizationActor,
    targetId: string,
    sessionVersion: number,
    context?: OrganizationRequestContext,
  ): Promise<OrganizationResponseDto> {
    if (actor.mode === 'PLATFORM') {
      await this.revalidatePlatformActor(actor.userId, sessionVersion);
    }

    const reactivated = await runWithTransactionRetry(
      () =>
        this.dataSource.transaction('READ COMMITTED', async (manager) => {
          const lockResources =
            actor.mode === 'PLATFORM'
              ? [`org:${targetId}`]
              : [`org:${actor.mspId}`, `org:${targetId}`];

          await acquireAdvisoryLocks(manager, lockResources);

          if (actor.mode === 'MSP') {
            await this.revalidateMspActor(actor.userId, actor.mspId, manager);
          }

          const target = await this.resolveTarget(
            actor,
            targetId,
            context,
            manager,
          );

          this.assertCanManageLifecycle(actor, target);

          if (target.status === OrganizationStatus.ACTIVE) {
            return target;
          }

          const previousStatus = target.status;
          target.status = OrganizationStatus.ACTIVE;
          const saved = await manager.getRepository(Organization).save(target);

          await this.auditService.record(
            {
              action: 'organization.reactivated',
              entityType: 'Organization',
              entityId: saved.id,
              actorUserId: actor.userId,
              organizationId: saved.id,
              metadata: {
                previousStatus,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );

          return saved;
        }),
      { isRetryable: isRetryableOrganizationError },
    );

    return this.toResponseDto(reactivated);
  }

  /**
   * Elimina lógicamente una organización MSP (modo PLATFORM) o CLIENT (modo MSP).
   * - MSP_ADMIN sobre su propia MSP recibe HTTP 403 (`assertCanManageLifecycle`).
   * - MSP: exige 0 CLIENT no eliminadas y 0 memberships activas en la MSP o en sus CLIENT (incluidas eliminadas).
   *   Si incumple ambas precondiciones, prevalece el mensaje de empresas cliente asociadas.
   * - CLIENT: exige 0 memberships activas en la CLIENT.
   * - Revoca los refresh tokens activos asociados a las organizaciones afectadas (sin revocar familias pendientes)
   *   y registra auditoría `organization.deleted` en la misma transacción.
   */
  async remove(
    actor: OrganizationActor,
    targetId: string,
    sessionVersion: number,
    context?: OrganizationRequestContext,
  ): Promise<void> {
    if (actor.mode === 'PLATFORM') {
      await this.revalidatePlatformActor(actor.userId, sessionVersion);

      await runWithTransactionRetry(
        () =>
          this.dataSource.transaction('READ COMMITTED', async (manager) => {
            const initialClients = await this.getMspClientsIncludingDeleted(
              manager,
              targetId,
            );
            const initialOrgIds = [
              targetId,
              ...initialClients.map((client) => client.id),
            ];

            const lockResources = initialOrgIds.map((id) => `org:${id}`);
            const acquiredKeys = await acquireAdvisoryLocks(
              manager,
              lockResources,
            );
            const acquiredKeySet = new Set(acquiredKeys);

            const target = await this.resolveTarget(
              actor,
              targetId,
              context,
              manager,
            );

            const reloadedClients = await this.getMspClientsIncludingDeleted(
              manager,
              target.id,
            );
            const reloadedOrgIds = [
              target.id,
              ...reloadedClients.map((client) => client.id),
            ];
            const requiredLockResources = reloadedOrgIds.map(
              (id) => `org:${id}`,
            );
            this.assertAllLockKeysAcquired(
              requiredLockResources,
              acquiredKeySet,
            );

            const hasNonDeletedClients = reloadedClients.some(
              (client) => client.deletedAt === null,
            );
            if (hasNonDeletedClients) {
              throw new ConflictException({
                statusCode: 409,
                message: CANNOT_DELETE_HAS_CLIENTS_MESSAGE,
              });
            }

            await this.assertNoActiveMemberships(manager, reloadedOrgIds);
            await this.assertNoNonDeletedAssets(manager, reloadedOrgIds);
            await this.assertNoNonDeletedTickets(manager, reloadedOrgIds);
            await this.assertNoNonDeletedMaintenanceTasks(
              manager,
              reloadedOrgIds,
            );

            const previousStatus = target.status;
            target.deletedAt = new Date();
            const saved = await manager
              .getRepository(Organization)
              .save(target);

            await this.sessionRevocationService.revokeActiveTenantTokens(
              manager,
              reloadedOrgIds,
            );

            await this.auditService.record(
              {
                action: 'organization.deleted',
                entityType: 'Organization',
                entityId: saved.id,
                actorUserId: actor.userId,
                organizationId: saved.id,
                metadata: {
                  previousStatus,
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }),
        { isRetryable: isRetryableOrganizationError },
      );

      return;
    }

    const mspActor = actor as Extract<OrganizationActor, { mode: 'MSP' }>;

    await runWithTransactionRetry(
      () =>
        this.dataSource.transaction('READ COMMITTED', async (manager) => {
          const lockResources = [`org:${mspActor.mspId}`, `org:${targetId}`];
          await acquireAdvisoryLocks(manager, lockResources);

          await this.revalidateMspActor(
            mspActor.userId,
            mspActor.mspId,
            manager,
          );

          const target = await this.resolveTarget(
            mspActor,
            targetId,
            context,
            manager,
          );

          this.assertCanManageLifecycle(mspActor, target);

          await this.assertNoActiveMemberships(manager, [target.id]);
          await this.assertNoNonDeletedAssets(manager, [target.id]);
          await this.assertNoNonDeletedTickets(manager, [target.id]);
          await this.assertNoNonDeletedMaintenanceTasks(manager, [target.id]);

          const previousStatus = target.status;
          target.deletedAt = new Date();
          const saved = await manager.getRepository(Organization).save(target);

          await this.sessionRevocationService.revokeActiveTenantTokens(
            manager,
            [saved.id],
          );

          await this.auditService.record(
            {
              action: 'organization.deleted',
              entityType: 'Organization',
              entityId: saved.id,
              actorUserId: mspActor.userId,
              organizationId: saved.id,
              metadata: {
                previousStatus,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );
        }),
      { isRetryable: isRetryableOrganizationError },
    );
  }

  private async assertNoActiveMemberships(
    manager: EntityManager,
    organizationIds: string[],
  ): Promise<void> {
    const activeUserIds = await this.getActiveMembershipUserIdsForOrgs(
      manager,
      organizationIds,
    );

    if (activeUserIds.length > 0) {
      throw new ConflictException({
        statusCode: 409,
        message: CANNOT_DELETE_HAS_ACTIVE_MEMBERSHIPS_MESSAGE,
      });
    }
  }

  private async assertNoNonDeletedAssets(
    manager: EntityManager,
    organizationIds: string[],
  ): Promise<void> {
    if (organizationIds.length === 0) {
      return;
    }

    const nonDeletedAssetsCount = await manager.getRepository(Asset).count({
      where: {
        organizationId: In(organizationIds),
      },
      withDeleted: false,
    });

    if (nonDeletedAssetsCount > 0) {
      throw new ConflictException({
        statusCode: 409,
        message: CANNOT_DELETE_HAS_ASSETS_MESSAGE,
      });
    }
  }

  private async assertNoNonDeletedTickets(
    manager: EntityManager,
    organizationIds: string[],
  ): Promise<void> {
    if (organizationIds.length === 0) {
      return;
    }

    const nonDeletedTicketsCount = await manager
      .getRepository(Ticket)
      .createQueryBuilder('ticket')
      .where('ticket.deletedAt IS NULL')
      .andWhere(
        '(ticket.organizationId IN (:...orgIds) OR ticket.mspId IN (:...orgIds))',
        { orgIds: organizationIds },
      )
      .getCount();

    if (nonDeletedTicketsCount > 0) {
      throw new ConflictException({
        statusCode: 409,
        message: CANNOT_DELETE_HAS_TICKETS_MESSAGE,
      });
    }
  }

  private async assertNoNonDeletedMaintenanceTasks(
    manager: EntityManager,
    organizationIds: string[],
  ): Promise<void> {
    if (organizationIds.length === 0) {
      return;
    }

    const nonDeletedMaintenanceTasksCount = await manager
      .getRepository(MaintenanceTask)
      .createQueryBuilder('task')
      .where('task.deletedAt IS NULL')
      .andWhere(
        '(task.organizationId IN (:...orgIds) OR task.mspId IN (:...orgIds))',
        { orgIds: organizationIds },
      )
      .getCount();

    if (nonDeletedMaintenanceTasksCount > 0) {
      throw new ConflictException({
        statusCode: 409,
        message: CANNOT_DELETE_HAS_MAINTENANCE_TASKS_MESSAGE,
      });
    }
  }

  private async getMspClientsIncludingDeleted(
    manager: EntityManager,
    mspId: string,
  ): Promise<Organization[]> {
    return await manager.getRepository(Organization).find({
      select: { id: true, deletedAt: true },
      where: {
        type: OrganizationType.CLIENT,
        mspId,
      },
      withDeleted: true,
    });
  }

  private async getActiveMembershipUserIdsForOrgs(
    manager: EntityManager,
    organizationIds: string[],
  ): Promise<string[]> {
    if (organizationIds.length === 0) {
      return [];
    }

    const memberships = await manager.getRepository(Membership).find({
      select: { userId: true },
      where: {
        organizationId: In(organizationIds),
        isActive: true,
      },
    });

    return Array.from(new Set(memberships.map((m) => m.userId)));
  }

  private assertAllLockKeysAcquired(
    requiredResources: string[],
    acquiredKeySet: Set<bigint>,
  ): void {
    for (const resource of requiredResources) {
      const requiredKey = deriveAdvisoryLockKey(resource);
      if (!acquiredKeySet.has(requiredKey)) {
        throw new LockSetChangedError();
      }
    }
  }

  /**
   * Mapea una entidad Organization a su DTO contractual de respuesta,
   * serializando fechas a ISO 8601 y omitiendo deletedAt y relaciones internas.
   */
  toResponseDto(org: Organization): OrganizationResponseDto {
    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      type: org.type,
      status: org.status,
      mspId: org.mspId,
      createdAt: org.createdAt.toISOString(),
      updatedAt: org.updatedAt.toISOString(),
    };
  }

  /**
   * Registra el evento de auditoría `auth.cross_tenant_denied` fuera de la transacción.
   * Si la escritura falla, se loguea pero no se interrumpe el error 404.
   */
  private async recordCrossTenantDenied(
    actor: OrganizationActor,
    attemptedOrganizationId: string,
    context?: OrganizationRequestContext,
  ): Promise<void> {
    try {
      await this.auditService.record({
        action: 'auth.cross_tenant_denied',
        entityType: 'Organization',
        entityId: attemptedOrganizationId,
        actorUserId: actor.userId,
        organizationId: null,
        metadata: {
          attemptedOrganizationId,
          method: context?.method?.toUpperCase() ?? 'UNKNOWN',
          actorMode: actor.mode,
        },
        ipAddress: context?.ipAddress ?? null,
        userAgent: context?.userAgent ?? null,
      });
    } catch (auditError) {
      this.logger.error(
        `Error registrando auditoría cross-tenant para la organización ${attemptedOrganizationId}`,
        auditError,
      );
    }
  }

  private normalizeAndValidateName(rawName: unknown): string {
    if (typeof rawName !== 'string') {
      throw new BadRequestException({
        statusCode: 400,
        message: 'El nombre debe ser una cadena de texto',
      });
    }

    const name = rawName.trim();
    if (name.length < MIN_NAME_LENGTH || name.length > MAX_NAME_LENGTH) {
      throw new BadRequestException({
        statusCode: 400,
        message: `El nombre debe tener entre ${MIN_NAME_LENGTH} y ${MAX_NAME_LENGTH} caracteres`,
      });
    }

    if (!NO_CONTROL_CHARACTERS_REGEX.test(name)) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'El nombre no puede contener caracteres de control',
      });
    }

    return name;
  }

  private normalizeAndValidateSlug(rawSlug: unknown): string {
    if (typeof rawSlug !== 'string') {
      throw new BadRequestException({
        statusCode: 400,
        message: 'El slug debe ser una cadena de texto',
      });
    }

    const slug = rawSlug.trim().toLowerCase();
    if (slug.length < MIN_SLUG_LENGTH || slug.length > MAX_SLUG_LENGTH) {
      throw new BadRequestException({
        statusCode: 400,
        message: `El slug debe tener entre ${MIN_SLUG_LENGTH} y ${MAX_SLUG_LENGTH} caracteres`,
      });
    }

    if (!SLUG_REGEX.test(slug)) {
      throw new BadRequestException({
        statusCode: 400,
        message:
          'El slug debe contener solo letras minúsculas y dígitos separados por guiones simples',
      });
    }

    return slug;
  }

  private async revalidatePlatformActor(
    userId: string,
    sessionVersion: number,
  ): Promise<void> {
    const user = await this.sessionService.findUserForSessionValidation(userId);

    if (
      !user ||
      user.platformRole !== Role.PLATFORM_ADMIN ||
      !user.isActive ||
      user.deletedAt !== null ||
      user.sessionVersion !== sessionVersion
    ) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: INVALID_SESSION_MESSAGE,
      });
    }
  }

  private async revalidateMspActor(
    userId: string,
    mspId: string,
    manager: EntityManager,
  ): Promise<void> {
    const effective = await this.sessionService.resolveEffectiveContext(
      userId,
      mspId,
      manager,
    );

    if (
      !effective ||
      effective.orgId !== mspId ||
      effective.mspId !== mspId ||
      effective.role !== Role.MSP_ADMIN
    ) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: INVALID_SESSION_MESSAGE,
      });
    }
  }

  private async persistOrganizationWithAudit(
    manager: EntityManager,
    actor: OrganizationActor,
    data: {
      name: string;
      slug: string;
      type: OrganizationType;
      mspId: string | null;
    },
    context?: OrganizationRequestContext,
  ): Promise<Organization> {
    const orgRepo = manager.getRepository(Organization);

    const existing = await orgRepo.findOne({
      where: { slug: data.slug },
      withDeleted: true,
    });

    if (existing) {
      throw new ConflictException({
        statusCode: 409,
        message: SLUG_ALREADY_IN_USE_MESSAGE,
      });
    }

    const entity = orgRepo.create({
      name: data.name,
      slug: data.slug,
      type: data.type,
      status: OrganizationStatus.ACTIVE,
      mspId: data.mspId,
    });

    let saved: Organization;
    try {
      saved = await orgRepo.save(entity);
    } catch (error: unknown) {
      if (this.isSlugUniqueViolation(error)) {
        throw new ConflictException({
          statusCode: 409,
          message: SLUG_ALREADY_IN_USE_MESSAGE,
        });
      }
      throw error;
    }

    await this.auditService.record(
      {
        action: 'organization.created',
        entityType: 'Organization',
        entityId: saved.id,
        actorUserId: actor.userId,
        organizationId: saved.id,
        metadata: {
          type: saved.type,
          mspId: saved.mspId,
        },
        ipAddress: context?.ipAddress ?? null,
        userAgent: context?.userAgent ?? null,
      },
      manager,
    );

    return saved;
  }

  private isSlugUniqueViolation(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
      return false;
    }

    const record = error as Record<string, unknown>;
    const driverError =
      record.driverError && typeof record.driverError === 'object'
        ? (record.driverError as Record<string, unknown>)
        : undefined;

    const code =
      typeof record.code === 'string'
        ? record.code
        : typeof driverError?.code === 'string'
          ? driverError.code
          : undefined;

    if (code !== '23505') {
      return false;
    }

    const detail =
      typeof driverError?.detail === 'string'
        ? driverError.detail
        : typeof record.detail === 'string'
          ? record.detail
          : undefined;

    if (detail && !detail.includes('(slug)')) {
      this.logger.error(
        'Violación de unicidad 23505 inesperada al guardar organización',
      );
      return false;
    }

    return true;
  }
}
