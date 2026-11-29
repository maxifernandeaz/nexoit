import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import { acquireAdvisoryLocks } from '../../common/utils/advisory-lock.util.js';
import { runWithTransactionRetry } from '../../common/utils/transaction-retry.util.js';
import { Asset } from '../../database/entities/asset.entity.js';
import {
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
  Role,
} from '../../database/entities/enums.js';
import { MaintenanceTask } from '../../database/entities/maintenance-task.entity.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { CreateMaintenanceTaskDto } from './dto/create-maintenance-task.dto.js';
import {
  ListMaintenanceTasksQueryDto,
  validateListMaintenanceTasksQuery,
} from './dto/list-maintenance-tasks-query.dto.js';
import {
  MaintenanceTaskListResponseDto,
  MaintenanceTaskResponseDto,
} from './dto/maintenance-task-response.dto.js';
import {
  UpdateMaintenanceTaskDto,
  validateUpdateMaintenanceTaskPayload,
} from './dto/update-maintenance-task.dto.js';
import {
  type MaintenanceUpdateSnapshot,
  computeMaintenanceUpdateDiff,
  computeNextScheduledAt,
  formatMaintenanceCode,
  isMaintenanceTaskOverdue,
  isMspStaffRole,
  normalizeNullableText,
  normalizeRequiredText,
  resolveAndValidateMaintenanceStatus,
  resolveMaintenanceStatusTimestamps,
  validateMaintenanceNotesForTargetStatus,
  validateScheduledAtEdit,
} from './maintenance-rules.js';
import {
  type MaintenanceRequestContext,
  MaintenanceScopeService,
} from './maintenance-scope.service.js';
import {
  ACCESS_DENIED_MESSAGE,
  ASSET_INVALID_MESSAGE,
  ASSIGNED_TECHNICIAN_INVALID_MESSAGE,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  MAINTENANCE_TASK_NOT_FOUND_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  escapeLikePattern,
} from './maintenance.constants.js';
import {
  LockSetChangedError,
  isRetryableMaintenanceError,
  mapMaintenancePersistenceError,
} from './maintenance.errors.js';

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(MaintenanceTask)
    private readonly maintenanceTaskRepository: Repository<MaintenanceTask>,
    private readonly maintenanceScopeService: MaintenanceScopeService,
    private readonly auditService: AuditService,
  ) {}

  // ─── CREATE ────────────────────────────────────────────────────────

  async create(
    auth: AuthContext,
    dto: CreateMaintenanceTaskDto,
    context?: MaintenanceRequestContext,
  ): Promise<MaintenanceTaskResponseDto> {
    const initialScope = await this.maintenanceScopeService.resolveForMutation(
      auth,
      dto.organizationId,
      { requireActive: true },
      context,
    );

    const clientId = initialScope.targetOrg.id;
    const mspId = initialScope.targetOrg.mspId;
    if (!mspId) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    const assignedToId = dto.assignedToId ?? null;
    const assetId = dto.assetId ?? null;
    const priority = dto.priority ?? MaintenancePriority.MEDIUM;
    const frequency = dto.frequency ?? MaintenanceFrequency.NONE;
    const scheduledAt = new Date(dto.scheduledAt);
    const normalizedTitle = normalizeRequiredText(dto.title);
    const normalizedDescription = normalizeNullableText(dto.description) ?? null;

    const lockKeys = [`org:${mspId}`, `org:${clientId}`];
    if (assignedToId) {
      lockKeys.push(`user:${assignedToId}`);
    }
    if (assetId) {
      lockKeys.push(`asset:${assetId}`);
    }

    return runWithTransactionRetry(
      () =>
        this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, lockKeys);

          const { targetOrg } =
            await this.maintenanceScopeService.resolveForMutation(
              auth,
              dto.organizationId,
              { requireActive: true, manager },
              context,
            );

          if (targetOrg.mspId !== mspId) {
            throw new LockSetChangedError();
          }

          if (assignedToId !== null) {
            await this.assertValidAssignedTechnician(
              manager,
              assignedToId,
              mspId,
            );
          }

          if (assetId !== null) {
            await this.assertValidAsset(manager, assetId, targetOrg.id);
          }

          const taskRepo = manager.getRepository(MaintenanceTask);
          const { taskNumber, code } = await this.allocateNextTaskNumberAndCode(
            taskRepo,
            mspId,
          );

          const task = taskRepo.create({
            mspId,
            organizationId: targetOrg.id,
            taskNumber,
            code,
            title: normalizedTitle,
            description: normalizedDescription,
            status: MaintenanceStatus.SCHEDULED,
            priority,
            frequency,
            scheduledAt,
            startedAt: null,
            completedAt: null,
            cancelledAt: null,
            completionNotes: null,
            cancellationReason: null,
            createdByUserId: auth.userId,
            assignedToId,
            assetId,
            previousTaskId: null,
          });

          let savedTask: MaintenanceTask;
          try {
            savedTask = await taskRepo.save(task);
          } catch (err: unknown) {
            const mapped = mapMaintenancePersistenceError(err);
            if (mapped) throw mapped;
            throw err;
          }

          await this.auditService.record(
            {
              action: 'maintenance.created',
              entityType: 'MaintenanceTask',
              entityId: savedTask.id,
              actorUserId: auth.userId,
              organizationId: savedTask.organizationId,
              metadata: {
                code: savedTask.code,
                priority: savedTask.priority,
                frequency: savedTask.frequency,
                status: savedTask.status,
                scheduledAt: savedTask.scheduledAt.toISOString(),
                assignedToId: savedTask.assignedToId,
                assetId: savedTask.assetId,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );

          if (savedTask.assignedToId !== null) {
            await this.auditService.record(
              {
                action: 'maintenance.assigned',
                entityType: 'MaintenanceTask',
                entityId: savedTask.id,
                actorUserId: auth.userId,
                organizationId: savedTask.organizationId,
                metadata: {
                  code: savedTask.code,
                  previousAssignedToId: null,
                  newAssignedToId: savedTask.assignedToId,
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          const loaded = await this.loadTaskWithRelations(
            manager,
            savedTask.id,
          );
          return this.toMaintenanceTaskResponseDto(loaded, new Date());
        }),
      { isRetryable: isRetryableMaintenanceError },
    );
  }

  // ─── FIND ALL ──────────────────────────────────────────────────────

  async findAll(
    auth: AuthContext,
    query: ListMaintenanceTasksQueryDto,
    context?: MaintenanceRequestContext,
  ): Promise<MaintenanceTaskListResponseDto> {
    validateListMaintenanceTasksQuery(query);

    const scope = await this.maintenanceScopeService.resolveForList(
      auth,
      query.organizationId,
      {},
      context,
    );

    const now = new Date();
    const page = query.page ?? DEFAULT_PAGE;
    const limit = query.limit ?? DEFAULT_LIMIT;

    if (scope.clientOrgIds.length === 0) {
      return {
        items: [],
        meta: { page, limit, total: 0, totalPages: 0 },
      };
    }

    const qb = this.maintenanceTaskRepository
      .createQueryBuilder('task')
      .withDeleted()
      .leftJoinAndSelect('task.organization', 'organization')
      .leftJoinAndSelect('task.createdBy', 'createdBy')
      .leftJoinAndSelect('task.assignedTo', 'assignedTo')
      .leftJoinAndSelect('task.asset', 'asset')
      .where('task.deletedAt IS NULL');

    if (scope.clientOrgIds.length === 1) {
      qb.andWhere('task.organizationId = :orgId', {
        orgId: scope.clientOrgIds[0],
      });
    } else {
      qb.andWhere('task.organizationId IN (:...orgIds)', {
        orgIds: scope.clientOrgIds,
      });
    }

    if (query.status !== undefined) {
      qb.andWhere('task.status = :status', { status: query.status });
    }

    if (query.priority !== undefined) {
      qb.andWhere('task.priority = :priority', { priority: query.priority });
    }

    if (query.frequency !== undefined) {
      qb.andWhere('task.frequency = :frequency', {
        frequency: query.frequency,
      });
    }

    if (query.assignedToId !== undefined) {
      qb.andWhere('task.assignedToId = :assignedToId', {
        assignedToId: query.assignedToId,
      });
    }

    if (query.unassigned !== undefined) {
      if (query.unassigned) {
        qb.andWhere('task.assignedToId IS NULL');
      } else {
        qb.andWhere('task.assignedToId IS NOT NULL');
      }
    }

    if (query.assetId !== undefined) {
      qb.andWhere('task.assetId = :assetId', { assetId: query.assetId });
    }

    if (query.overdue !== undefined) {
      const overdueStatuses = [
        MaintenanceStatus.SCHEDULED,
        MaintenanceStatus.IN_PROGRESS,
      ];
      if (query.overdue) {
        qb.andWhere(
          'task.scheduledAt < :now AND task.status IN (:...overdueStatuses)',
          { now, overdueStatuses },
        );
      } else {
        qb.andWhere(
          'NOT (task.scheduledAt < :now AND task.status IN (:...overdueStatuses))',
          { now, overdueStatuses },
        );
      }
    }

    if (query.search !== undefined) {
      const escapedSearch = escapeLikePattern(query.search);
      const pattern = `%${escapedSearch}%`;
      qb.andWhere(
        `(
          task.code ILIKE :searchPattern ESCAPE '\\'
          OR task.title ILIKE :searchPattern ESCAPE '\\'
        )`,
        { searchPattern: pattern },
      );
    }

    qb.orderBy('task.scheduledAt', 'ASC').addOrderBy('task.id', 'ASC');
    qb.skip((page - 1) * limit).take(limit);

    const [tasks, total] = await qb.getManyAndCount();
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return {
      items: tasks.map((task) => this.toMaintenanceTaskResponseDto(task, now)),
      meta: { page, limit, total, totalPages },
    };
  }

  // ─── FIND ONE ──────────────────────────────────────────────────────

  async findOne(
    auth: AuthContext,
    taskId: string,
    context?: MaintenanceRequestContext,
  ): Promise<MaintenanceTaskResponseDto> {
    const task = await this.maintenanceScopeService.resolveTaskAccess(
      auth,
      taskId,
      { requireActiveOrg: false },
      context,
    );

    const now = new Date();
    const loaded = await this.loadTaskWithRelations(
      this.maintenanceTaskRepository.manager,
      task.id,
    );
    return this.toMaintenanceTaskResponseDto(loaded, now);
  }

  // ─── UPDATE ────────────────────────────────────────────────────────

  async update(
    auth: AuthContext,
    taskId: string,
    dto: UpdateMaintenanceTaskDto,
    context?: MaintenanceRequestContext,
  ): Promise<MaintenanceTaskResponseDto> {
    validateUpdateMaintenanceTaskPayload(dto);

    if (
      auth.platformRole === Role.PLATFORM_ADMIN ||
      !auth.role ||
      !isMspStaffRole(auth.role)
    ) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    const buildLockKeys = (
      mspId: string,
      orgId: string,
      prevAssignedToId: string | null,
      newAssignedToIdInput: string | null | undefined,
      prevAssetId: string | null,
      newAssetIdInput: string | null | undefined,
    ): string[] => {
      const keys: string[] = [
        `maintenance:${taskId}`,
        `org:${mspId}`,
        `org:${orgId}`,
      ];
      if (prevAssignedToId) {
        keys.push(`user:${prevAssignedToId}`);
      }
      if (newAssignedToIdInput) {
        keys.push(`user:${newAssignedToIdInput}`);
      }
      if (prevAssetId) {
        keys.push(`asset:${prevAssetId}`);
      }
      if (newAssetIdInput) {
        keys.push(`asset:${newAssetIdInput}`);
      }
      return keys;
    };

    return runWithTransactionRetry(
      async () => {
        const candidateTask =
          await this.maintenanceScopeService.resolveTaskAccess(
            auth,
            taskId,
            { requireActiveOrg: true, requireWrite: true },
            context,
          );

        const initialLockKeys = buildLockKeys(
          candidateTask.mspId,
          candidateTask.organizationId,
          candidateTask.assignedToId,
          dto.assignedToId,
          candidateTask.assetId,
          dto.assetId,
        );

        return this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, initialLockKeys);

          const taskRepo = manager.getRepository(MaintenanceTask);
          const reloadedTask = await taskRepo.findOne({
            where: { id: taskId },
            withDeleted: true,
            relations: ['organization'],
          });

          if (!reloadedTask || reloadedTask.deletedAt !== null) {
            throw new NotFoundException(MAINTENANCE_TASK_NOT_FOUND_MESSAGE);
          }

          const requiredLockKeys = buildLockKeys(
            reloadedTask.mspId,
            reloadedTask.organizationId,
            reloadedTask.assignedToId,
            dto.assignedToId,
            reloadedTask.assetId,
            dto.assetId,
          );

          if (!this.areLockKeysCovered(initialLockKeys, requiredLockKeys)) {
            throw new LockSetChangedError();
          }

          await this.maintenanceScopeService.assertTaskScope(
            auth,
            reloadedTask,
            { requireActiveOrg: true, requireWrite: true, manager },
            context,
          );

          const targetStatus = resolveAndValidateMaintenanceStatus(
            reloadedTask.status,
            dto.status,
          );

          const nextTitle =
            dto.title !== undefined
              ? normalizeRequiredText(dto.title)
              : reloadedTask.title;
          const nextDescription =
            dto.description !== undefined
              ? (normalizeNullableText(dto.description) ?? null)
              : reloadedTask.description;
          const nextPriority = dto.priority ?? reloadedTask.priority;
          const nextFrequency = dto.frequency ?? reloadedTask.frequency;
          const nextScheduledAt =
            dto.scheduledAt !== undefined
              ? new Date(dto.scheduledAt)
              : reloadedTask.scheduledAt;
          const nextAssignedToId =
            dto.assignedToId !== undefined
              ? dto.assignedToId
              : reloadedTask.assignedToId;
          const nextAssetId =
            dto.assetId !== undefined ? dto.assetId : reloadedTask.assetId;
          const nextCompletionNotes =
            dto.completionNotes !== undefined
              ? (normalizeNullableText(dto.completionNotes) ?? null)
              : reloadedTask.completionNotes;
          const nextCancellationReason =
            dto.cancellationReason !== undefined
              ? (normalizeNullableText(dto.cancellationReason) ?? null)
              : reloadedTask.cancellationReason;

          validateScheduledAtEdit({
            currentScheduledAt: reloadedTask.scheduledAt,
            nextScheduledAt,
            targetStatus,
          });

          validateMaintenanceNotesForTargetStatus({
            targetStatus,
            completionNotes: nextCompletionNotes,
            cancellationReason: nextCancellationReason,
          });

          if (
            nextAssignedToId !== null &&
            nextAssignedToId !== reloadedTask.assignedToId
          ) {
            await this.assertValidAssignedTechnician(
              manager,
              nextAssignedToId,
              reloadedTask.mspId,
            );
          }

          if (
            nextAssetId !== null &&
            nextAssetId !== reloadedTask.assetId
          ) {
            await this.assertValidAsset(
              manager,
              nextAssetId,
              reloadedTask.organizationId,
            );
          }

          const currentSnapshot: MaintenanceUpdateSnapshot = {
            title: reloadedTask.title,
            description: reloadedTask.description,
            priority: reloadedTask.priority,
            frequency: reloadedTask.frequency,
            status: reloadedTask.status,
            scheduledAt: reloadedTask.scheduledAt,
            assignedToId: reloadedTask.assignedToId,
            assetId: reloadedTask.assetId,
            completionNotes: reloadedTask.completionNotes,
            cancellationReason: reloadedTask.cancellationReason,
          };

          const nextSnapshot: MaintenanceUpdateSnapshot = {
            title: nextTitle,
            description: nextDescription,
            priority: nextPriority,
            frequency: nextFrequency,
            status: targetStatus,
            scheduledAt: nextScheduledAt,
            assignedToId: nextAssignedToId,
            assetId: nextAssetId,
            completionNotes: nextCompletionNotes,
            cancellationReason: nextCancellationReason,
          };

          const diff = computeMaintenanceUpdateDiff(
            currentSnapshot,
            nextSnapshot,
          );
          const now = new Date();

          if (diff.isNoOp) {
            const loaded = await this.loadTaskWithRelations(
              manager,
              reloadedTask.id,
            );
            return this.toMaintenanceTaskResponseDto(loaded, now);
          }

          const { startedAt, completedAt, cancelledAt } =
            resolveMaintenanceStatusTimestamps({
              currentStatus: reloadedTask.status,
              targetStatus,
              currentStartedAt: reloadedTask.startedAt,
              currentCompletedAt: reloadedTask.completedAt,
              currentCancelledAt: reloadedTask.cancelledAt,
              now,
            });

          reloadedTask.title = nextSnapshot.title;
          reloadedTask.description = nextSnapshot.description;
          reloadedTask.priority = nextSnapshot.priority;
          reloadedTask.frequency = nextSnapshot.frequency;
          reloadedTask.status = nextSnapshot.status;
          reloadedTask.scheduledAt = nextSnapshot.scheduledAt;
          reloadedTask.assignedToId = nextSnapshot.assignedToId;
          reloadedTask.assetId = nextSnapshot.assetId;
          reloadedTask.completionNotes = nextSnapshot.completionNotes;
          reloadedTask.cancellationReason = nextSnapshot.cancellationReason;
          reloadedTask.startedAt = startedAt;
          reloadedTask.completedAt = completedAt;
          reloadedTask.cancelledAt = cancelledAt;

          let savedTask: MaintenanceTask;
          try {
            savedTask = await taskRepo.save(reloadedTask);
          } catch (err: unknown) {
            const mapped = mapMaintenancePersistenceError(err);
            if (mapped) throw mapped;
            throw err;
          }

          let nextRecurrenceTask: MaintenanceTask | null = null;
          if (diff.shouldRecur) {
            nextRecurrenceTask = await this.createNextRecurrenceTask(
              manager,
              taskRepo,
              savedTask,
              auth.userId,
            );
          }

          if (diff.changedFields.length > 0) {
            await this.auditService.record(
              {
                action: 'maintenance.updated',
                entityType: 'MaintenanceTask',
                entityId: savedTask.id,
                actorUserId: auth.userId,
                organizationId: savedTask.organizationId,
                metadata: {
                  code: savedTask.code,
                  changedFields: diff.changedFields,
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          if (diff.statusChanged) {
            await this.auditService.record(
              {
                action: 'maintenance.status_changed',
                entityType: 'MaintenanceTask',
                entityId: savedTask.id,
                actorUserId: auth.userId,
                organizationId: savedTask.organizationId,
                metadata: {
                  code: savedTask.code,
                  previousStatus: currentSnapshot.status,
                  newStatus: nextSnapshot.status,
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          if (diff.transitionedToCompleted) {
            await this.auditService.record(
              {
                action: 'maintenance.completed',
                entityType: 'MaintenanceTask',
                entityId: savedTask.id,
                actorUserId: auth.userId,
                organizationId: savedTask.organizationId,
                metadata: {
                  code: savedTask.code,
                  previousStatus: currentSnapshot.status,
                  hasCompletionNotes: savedTask.completionNotes !== null,
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          if (nextRecurrenceTask !== null) {
            await this.auditService.record(
              {
                action: 'maintenance.recurred',
                entityType: 'MaintenanceTask',
                entityId: nextRecurrenceTask.id,
                actorUserId: auth.userId,
                organizationId: nextRecurrenceTask.organizationId,
                metadata: {
                  code: nextRecurrenceTask.code,
                  previousTaskId: savedTask.id,
                  previousTaskCode: savedTask.code,
                  frequency: nextRecurrenceTask.frequency,
                  scheduledAt: nextRecurrenceTask.scheduledAt.toISOString(),
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          if (diff.assigned) {
            await this.auditService.record(
              {
                action: 'maintenance.assigned',
                entityType: 'MaintenanceTask',
                entityId: savedTask.id,
                actorUserId: auth.userId,
                organizationId: savedTask.organizationId,
                metadata: {
                  code: savedTask.code,
                  previousAssignedToId: currentSnapshot.assignedToId,
                  newAssignedToId: nextSnapshot.assignedToId,
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          if (diff.unassigned) {
            await this.auditService.record(
              {
                action: 'maintenance.unassigned',
                entityType: 'MaintenanceTask',
                entityId: savedTask.id,
                actorUserId: auth.userId,
                organizationId: savedTask.organizationId,
                metadata: {
                  code: savedTask.code,
                  previousAssignedToId: currentSnapshot.assignedToId,
                  reason: 'manual_unassign',
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          const loaded = await this.loadTaskWithRelations(
            manager,
            savedTask.id,
          );
          return this.toMaintenanceTaskResponseDto(loaded, now);
        });
      },
      { isRetryable: isRetryableMaintenanceError },
    );
  }

  // ─── REMOVE (SOFT DELETE) ──────────────────────────────────────────

  async remove(
    auth: AuthContext,
    taskId: string,
    context?: MaintenanceRequestContext,
  ): Promise<void> {
    if (
      auth.platformRole === Role.PLATFORM_ADMIN ||
      auth.role !== Role.MSP_ADMIN
    ) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    const buildLockKeys = (mspId: string, orgId: string): string[] => [
      `org:${mspId}`,
      `org:${orgId}`,
      `maintenance:${taskId}`,
    ];

    await runWithTransactionRetry(
      async () => {
        const initialTask =
          await this.maintenanceScopeService.resolveTaskAccess(
            auth,
            taskId,
            { requireActiveOrg: true, requireDelete: true },
            context,
          );

        const initialLockKeys = buildLockKeys(
          initialTask.mspId,
          initialTask.organizationId,
        );

        return this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, initialLockKeys);

          const taskRepo = manager.getRepository(MaintenanceTask);
          const task = await taskRepo.findOne({
            where: { id: taskId },
            withDeleted: true,
            relations: ['organization'],
          });

          if (!task || task.deletedAt !== null) {
            throw new NotFoundException(MAINTENANCE_TASK_NOT_FOUND_MESSAGE);
          }

          const requiredLockKeys = buildLockKeys(
            task.mspId,
            task.organizationId,
          );
          if (!this.areLockSetsEqual(initialLockKeys, requiredLockKeys)) {
            throw new LockSetChangedError();
          }

          await this.maintenanceScopeService.assertTaskScope(
            auth,
            task,
            { requireActiveOrg: true, requireDelete: true, manager },
            context,
          );

          const previousStatus = task.status;
          task.deletedAt = new Date();
          await taskRepo.save(task);

          await this.auditService.record(
            {
              action: 'maintenance.deleted',
              entityType: 'MaintenanceTask',
              entityId: task.id,
              actorUserId: auth.userId,
              organizationId: task.organizationId,
              metadata: {
                code: task.code,
                previousStatus,
                assignedToId: task.assignedToId,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );
        });
      },
      { isRetryable: isRetryableMaintenanceError },
    );
  }

  // ─── Helpers privados ────────────────────────────────────────────

  private async allocateNextTaskNumberAndCode(
    taskRepo: Repository<MaintenanceTask>,
    mspId: string,
  ): Promise<{ taskNumber: number; code: string }> {
    const rawMax = await taskRepo
      .createQueryBuilder('task')
      .withDeleted()
      .select('COALESCE(MAX(task.taskNumber), 0)', 'maxNumber')
      .where('task.mspId = :mspId', { mspId })
      .getRawOne<{ maxNumber: string | number }>();

    const taskNumber = Number(rawMax?.maxNumber ?? 0) + 1;
    const code = formatMaintenanceCode(taskNumber);
    return { taskNumber, code };
  }

  private async createNextRecurrenceTask(
    manager: EntityManager,
    taskRepo: Repository<MaintenanceTask>,
    completedTask: MaintenanceTask,
    actorUserId: string,
  ): Promise<MaintenanceTask> {
    const nextScheduledAt = computeNextScheduledAt(
      completedTask.scheduledAt,
      completedTask.frequency,
    );
    if (!nextScheduledAt) {
      throw new LockSetChangedError();
    }

    let nextAssetId: string | null = null;
    if (completedTask.assetId !== null) {
      const activeAsset = await manager.getRepository(Asset).findOne({
        where: {
          id: completedTask.assetId,
          organizationId: completedTask.organizationId,
        },
        withDeleted: false,
        select: { id: true },
      });
      nextAssetId = activeAsset ? activeAsset.id : null;
    }

    let nextAssignedToId: string | null = null;
    if (completedTask.assignedToId !== null) {
      const isTechnicianValid = await this.isActiveMspTechnician(
        manager,
        completedTask.assignedToId,
        completedTask.mspId,
      );
      nextAssignedToId = isTechnicianValid ? completedTask.assignedToId : null;
    }

    const { taskNumber, code } = await this.allocateNextTaskNumberAndCode(
      taskRepo,
      completedTask.mspId,
    );

    const nextTask = taskRepo.create({
      mspId: completedTask.mspId,
      organizationId: completedTask.organizationId,
      taskNumber,
      code,
      title: completedTask.title,
      description: completedTask.description,
      status: MaintenanceStatus.SCHEDULED,
      priority: completedTask.priority,
      frequency: completedTask.frequency,
      scheduledAt: nextScheduledAt,
      startedAt: null,
      completedAt: null,
      cancelledAt: null,
      completionNotes: null,
      cancellationReason: null,
      createdByUserId: actorUserId,
      assignedToId: nextAssignedToId,
      assetId: nextAssetId,
      previousTaskId: completedTask.id,
    });

    try {
      return await taskRepo.save(nextTask);
    } catch (err: unknown) {
      const mapped = mapMaintenancePersistenceError(err);
      if (mapped) throw mapped;
      throw err;
    }
  }

  private async isActiveMspTechnician(
    manager: EntityManager,
    userId: string,
    mspId: string,
  ): Promise<boolean> {
    const user = await manager.getRepository(User).findOne({
      where: { id: userId },
      withDeleted: false,
      select: { id: true, isActive: true },
    });

    if (!user || !user.isActive) {
      return false;
    }

    const membership = await manager.getRepository(Membership).findOne({
      where: {
        userId,
        organizationId: mspId,
        isActive: true,
        role: In([Role.MSP_ADMIN, Role.MSP_TECHNICIAN]),
      },
      select: { id: true },
    });

    return Boolean(membership);
  }

  private async assertValidAssignedTechnician(
    manager: EntityManager,
    userId: string,
    mspId: string,
  ): Promise<void> {
    const isValid = await this.isActiveMspTechnician(manager, userId, mspId);
    if (!isValid) {
      throw new BadRequestException(ASSIGNED_TECHNICIAN_INVALID_MESSAGE);
    }
  }

  private async assertValidAsset(
    manager: EntityManager,
    assetId: string,
    clientOrgId: string,
  ): Promise<void> {
    const asset = await manager.getRepository(Asset).findOne({
      where: {
        id: assetId,
        organizationId: clientOrgId,
      },
      withDeleted: false,
      select: { id: true },
    });

    if (!asset) {
      throw new BadRequestException(ASSET_INVALID_MESSAGE);
    }
  }

  private async loadTaskWithRelations(
    manager: EntityManager,
    taskId: string,
  ): Promise<MaintenanceTask> {
    const task = await manager
      .getRepository(MaintenanceTask)
      .createQueryBuilder('task')
      .withDeleted()
      .leftJoinAndSelect('task.organization', 'organization')
      .leftJoinAndSelect('task.createdBy', 'createdBy')
      .leftJoinAndSelect('task.assignedTo', 'assignedTo')
      .leftJoinAndSelect('task.asset', 'asset')
      .where('task.id = :taskId', { taskId })
      .andWhere('task.deletedAt IS NULL')
      .getOne();

    if (!task) {
      throw new NotFoundException(MAINTENANCE_TASK_NOT_FOUND_MESSAGE);
    }

    return task;
  }

  private toMaintenanceTaskResponseDto(
    task: MaintenanceTask,
    now: Date,
  ): MaintenanceTaskResponseDto {
    const org = task.organization;
    const createdBy = task.createdBy;
    const assignedTo = task.assignedTo;
    const asset = task.asset;

    return {
      id: task.id,
      organizationId: task.organizationId,
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        status: org.status,
      },
      taskNumber: task.taskNumber,
      code: task.code,
      title: task.title,
      description: task.description,
      status: task.status,
      priority: task.priority,
      frequency: task.frequency,
      scheduledAt: task.scheduledAt.toISOString(),
      startedAt: task.startedAt ? task.startedAt.toISOString() : null,
      completedAt: task.completedAt ? task.completedAt.toISOString() : null,
      cancelledAt: task.cancelledAt ? task.cancelledAt.toISOString() : null,
      completionNotes: task.completionNotes,
      cancellationReason: task.cancellationReason,
      isOverdue: isMaintenanceTaskOverdue(task.status, task.scheduledAt, now),
      createdByUserId: task.createdByUserId,
      createdBy: {
        id: createdBy.id,
        fullName: createdBy.fullName,
      },
      assignedToId: task.assignedToId,
      assignedTo: assignedTo
        ? {
            id: assignedTo.id,
            fullName: assignedTo.fullName,
          }
        : null,
      assetId: task.assetId,
      asset: asset
        ? {
            id: asset.id,
            name: asset.name,
            assetTag: asset.assetTag,
            category: asset.category,
            status: asset.status,
          }
        : null,
      previousTaskId: task.previousTaskId,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    };
  }

  private areLockKeysCovered(acquired: string[], required: string[]): boolean {
    const acquiredSet = new Set(acquired);
    for (const key of required) {
      if (!acquiredSet.has(key)) return false;
    }
    return true;
  }

  private areLockSetsEqual(a: string[], b: string[]): boolean {
    const setA = new Set(a);
    const setB = new Set(b);
    if (setA.size !== setB.size) return false;
    for (const key of setA) {
      if (!setB.has(key)) return false;
    }
    return true;
  }
}
