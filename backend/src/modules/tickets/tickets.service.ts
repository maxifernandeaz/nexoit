import {
  BadRequestException,
  ConflictException,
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
  Role,
  TicketPriority,
  TicketStatus,
} from '../../database/entities/enums.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { TicketComment } from '../../database/entities/ticket-comment.entity.js';
import { Ticket } from '../../database/entities/ticket.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { CreateTicketCommentDto } from './dto/create-ticket-comment.dto.js';
import { CreateTicketDto } from './dto/create-ticket.dto.js';
import { ListTicketCommentsQueryDto } from './dto/list-ticket-comments-query.dto.js';
import {
  ListTicketsQueryDto,
  validateListTicketsQuery,
} from './dto/list-tickets-query.dto.js';
import {
  TicketCommentListResponseDto,
  TicketCommentResponseDto,
} from './dto/ticket-comment-response.dto.js';
import {
  TicketListResponseDto,
  TicketResponseDto,
} from './dto/ticket-response.dto.js';
import {
  UpdateTicketDto,
  validateUpdateTicketPayload,
} from './dto/update-ticket.dto.js';
import {
  type TicketUpdateSnapshot,
  computeTicketUpdateDiff,
  formatTicketCode,
  isClientRole,
  normalizeRequiredText,
  resolveTicketStatusTimestamps,
  validateTicketPatchPermissionsAndTransition,
} from './tickets-rules.js';
import {
  type TicketRequestContext,
  TicketsScopeService,
} from './tickets-scope.service.js';
import {
  ACCESS_DENIED_MESSAGE,
  ASSET_INVALID_MESSAGE,
  ASSIGNED_TECHNICIAN_INVALID_MESSAGE,
  CLOSED_TICKET_NO_COMMENTS_MESSAGE,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  INTERNAL_COMMENT_FORBIDDEN_FOR_CLIENT_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  REQUESTER_INVALID_MESSAGE,
  TICKET_NOT_FOUND_MESSAGE,
  escapeLikePattern,
} from './tickets.constants.js';
import {
  LockSetChangedError,
  isRetryableTicketError,
  mapTicketPersistenceError,
} from './tickets.errors.js';

@Injectable()
export class TicketsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Ticket)
    private readonly ticketRepository: Repository<Ticket>,
    @InjectRepository(TicketComment)
    private readonly ticketCommentRepository: Repository<TicketComment>,
    private readonly ticketsScopeService: TicketsScopeService,
    private readonly auditService: AuditService,
  ) {}

  // ─── CREATE ────────────────────────────────────────────────────────

  async create(
    auth: AuthContext,
    dto: CreateTicketDto,
    context?: TicketRequestContext,
  ): Promise<TicketResponseDto> {
    const initialScope = await this.ticketsScopeService.resolveForMutation(
      auth,
      dto.organizationId,
      { requireActive: true },
      context,
    );

    const actorRole = initialScope.actorRole;
    const clientId = initialScope.targetOrg.id;
    const mspId = initialScope.targetOrg.mspId;
    if (!mspId) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    let requesterId: string | null;
    let assignedToId: string | null;

    if (isClientRole(actorRole)) {
      if (dto.requesterId !== undefined || dto.assignedToId !== undefined) {
        throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
      }
      requesterId = auth.userId;
      assignedToId = null;
    } else {
      requesterId = dto.requesterId ?? null;
      assignedToId = dto.assignedToId ?? null;
    }

    const assetId = dto.assetId ?? null;
    const priority = dto.priority ?? TicketPriority.MEDIUM;
    const normalizedTitle = normalizeRequiredText(dto.title);
    const normalizedDescription = normalizeRequiredText(dto.description);

    const lockKeys = [`org:${mspId}`, `org:${clientId}`];
    if (requesterId) {
      lockKeys.push(`user:${requesterId}`);
    }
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
            await this.ticketsScopeService.resolveForMutation(
              auth,
              dto.organizationId,
              { requireActive: true, manager },
              context,
            );

          if (targetOrg.mspId !== mspId) {
            throw new LockSetChangedError();
          }

          if (!isClientRole(actorRole) && requesterId !== null) {
            await this.assertValidRequester(manager, requesterId, targetOrg.id);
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

          const ticketRepo = manager.getRepository(Ticket);
          const rawMax = await ticketRepo
            .createQueryBuilder('ticket')
            .withDeleted()
            .select('COALESCE(MAX(ticket.ticketNumber), 0)', 'maxNumber')
            .where('ticket.mspId = :mspId', { mspId })
            .getRawOne<{ maxNumber: string | number }>();

          const ticketNumber = Number(rawMax?.maxNumber ?? 0) + 1;
          const code = formatTicketCode(ticketNumber);

          const ticket = ticketRepo.create({
            mspId,
            organizationId: targetOrg.id,
            ticketNumber,
            code,
            title: normalizedTitle,
            description: normalizedDescription,
            status: TicketStatus.OPEN,
            priority,
            category: dto.category,
            createdByUserId: auth.userId,
            requesterId,
            assignedToId,
            assetId,
            resolvedAt: null,
            closedAt: null,
          });

          let savedTicket: Ticket;
          try {
            savedTicket = await ticketRepo.save(ticket);
          } catch (err: unknown) {
            const mapped = mapTicketPersistenceError(err);
            if (mapped) throw mapped;
            throw err;
          }

          await this.auditService.record(
            {
              action: 'ticket.created',
              entityType: 'Ticket',
              entityId: savedTicket.id,
              actorUserId: auth.userId,
              organizationId: savedTicket.organizationId,
              metadata: {
                code: savedTicket.code,
                priority: savedTicket.priority,
                category: savedTicket.category,
                status: savedTicket.status,
                requesterId: savedTicket.requesterId,
                assignedToId: savedTicket.assignedToId,
                assetId: savedTicket.assetId,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );

          if (savedTicket.assignedToId !== null) {
            await this.auditService.record(
              {
                action: 'ticket.assigned',
                entityType: 'Ticket',
                entityId: savedTicket.id,
                actorUserId: auth.userId,
                organizationId: savedTicket.organizationId,
                metadata: {
                  code: savedTicket.code,
                  previousAssignedToId: null,
                  newAssignedToId: savedTicket.assignedToId,
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          const loaded = await this.loadTicketWithRelations(
            manager,
            savedTicket.id,
          );
          return this.toTicketResponseDto(loaded);
        }),
      { isRetryable: isRetryableTicketError },
    );
  }

  // ─── FIND ALL ──────────────────────────────────────────────────────

  async findAll(
    auth: AuthContext,
    query: ListTicketsQueryDto,
    context?: TicketRequestContext,
  ): Promise<TicketListResponseDto> {
    validateListTicketsQuery(query);

    const scope = await this.ticketsScopeService.resolveForList(
      auth,
      query.organizationId,
      {},
      context,
    );

    this.ticketsScopeService.assertListRequesterFilter(auth, query.requesterId);

    const page = query.page ?? DEFAULT_PAGE;
    const limit = query.limit ?? DEFAULT_LIMIT;

    if (scope.clientOrgIds.length === 0) {
      return {
        items: [],
        meta: { page, limit, total: 0, totalPages: 0 },
      };
    }

    const qb = this.ticketRepository
      .createQueryBuilder('ticket')
      .withDeleted()
      .leftJoinAndSelect('ticket.organization', 'organization')
      .leftJoinAndSelect('ticket.createdBy', 'createdBy')
      .leftJoinAndSelect('ticket.requester', 'requester')
      .leftJoinAndSelect('ticket.assignedTo', 'assignedTo')
      .leftJoinAndSelect('ticket.asset', 'asset')
      .where('ticket.deletedAt IS NULL');

    if (scope.clientOrgIds.length === 1) {
      qb.andWhere('ticket.organizationId = :orgId', {
        orgId: scope.clientOrgIds[0],
      });
    } else {
      qb.andWhere('ticket.organizationId IN (:...orgIds)', {
        orgIds: scope.clientOrgIds,
      });
    }

    if (scope.actorRole === Role.CLIENT_USER) {
      qb.andWhere('ticket.requesterId = :forcedRequesterId', {
        forcedRequesterId: auth.userId,
      });
    } else if (query.requesterId !== undefined) {
      qb.andWhere('ticket.requesterId = :requesterId', {
        requesterId: query.requesterId,
      });
    }

    if (query.status !== undefined) {
      qb.andWhere('ticket.status = :status', { status: query.status });
    }

    if (query.priority !== undefined) {
      qb.andWhere('ticket.priority = :priority', { priority: query.priority });
    }

    if (query.category !== undefined) {
      qb.andWhere('ticket.category = :category', { category: query.category });
    }

    if (query.assignedToId !== undefined) {
      qb.andWhere('ticket.assignedToId = :assignedToId', {
        assignedToId: query.assignedToId,
      });
    }

    if (query.unassigned !== undefined) {
      if (query.unassigned) {
        qb.andWhere('ticket.assignedToId IS NULL');
      } else {
        qb.andWhere('ticket.assignedToId IS NOT NULL');
      }
    }

    if (query.assetId !== undefined) {
      qb.andWhere('ticket.assetId = :assetId', { assetId: query.assetId });
    }

    if (query.search !== undefined) {
      const escapedSearch = escapeLikePattern(query.search);
      const pattern = `%${escapedSearch}%`;
      qb.andWhere(
        `(
          ticket.code ILIKE :searchPattern ESCAPE '\\'
          OR ticket.title ILIKE :searchPattern ESCAPE '\\'
          OR ticket.description ILIKE :searchPattern ESCAPE '\\'
        )`,
        { searchPattern: pattern },
      );
    }

    qb.orderBy('ticket.createdAt', 'DESC').addOrderBy('ticket.id', 'DESC');
    qb.skip((page - 1) * limit).take(limit);

    const [tickets, total] = await qb.getManyAndCount();
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return {
      items: tickets.map((ticket) => this.toTicketResponseDto(ticket)),
      meta: { page, limit, total, totalPages },
    };
  }

  // ─── FIND ONE ──────────────────────────────────────────────────────

  async findOne(
    auth: AuthContext,
    ticketId: string,
    context?: TicketRequestContext,
  ): Promise<TicketResponseDto> {
    const ticket = await this.ticketsScopeService.resolveTicketAccess(
      auth,
      ticketId,
      { requireActiveOrg: false },
      context,
    );

    const loaded = await this.loadTicketWithRelations(
      this.ticketRepository.manager,
      ticket.id,
    );
    return this.toTicketResponseDto(loaded);
  }

  // ─── UPDATE ────────────────────────────────────────────────────────

  async update(
    auth: AuthContext,
    ticketId: string,
    dto: UpdateTicketDto,
    context?: TicketRequestContext,
  ): Promise<TicketResponseDto> {
    validateUpdateTicketPayload(dto);

    const buildLockKeys = (
      mspId: string,
      orgId: string,
      prevAssignedToId: string | null,
      newAssignedToIdInput: string | null | undefined,
      newAssetIdInput: string | null | undefined,
    ): string[] => {
      const keys: string[] = [
        `ticket:${ticketId}`,
        `org:${mspId}`,
        `org:${orgId}`,
      ];
      if (prevAssignedToId) {
        keys.push(`user:${prevAssignedToId}`);
      }
      if (
        newAssignedToIdInput !== undefined &&
        newAssignedToIdInput !== null &&
        newAssignedToIdInput !== prevAssignedToId
      ) {
        keys.push(`user:${newAssignedToIdInput}`);
      }
      if (newAssetIdInput !== undefined && newAssetIdInput !== null) {
        keys.push(`asset:${newAssetIdInput}`);
      }
      return keys;
    };

    return runWithTransactionRetry(
      async () => {
        const candidateTicket =
          await this.ticketsScopeService.resolveTicketAccess(
            auth,
            ticketId,
            { requireActiveOrg: true },
            context,
          );

        const initialLockKeys = buildLockKeys(
          candidateTicket.mspId,
          candidateTicket.organizationId,
          candidateTicket.assignedToId,
          dto.assignedToId,
          dto.assetId,
        );

        return this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, initialLockKeys);

          const ticketRepo = manager.getRepository(Ticket);
          const reloadedTicket = await ticketRepo.findOne({
            where: { id: ticketId },
            withDeleted: true,
            relations: ['organization'],
          });

          if (!reloadedTicket || reloadedTicket.deletedAt !== null) {
            throw new NotFoundException(TICKET_NOT_FOUND_MESSAGE);
          }

          const requiredLockKeys = buildLockKeys(
            reloadedTicket.mspId,
            reloadedTicket.organizationId,
            reloadedTicket.assignedToId,
            dto.assignedToId,
            dto.assetId,
          );

          if (!this.areLockKeysCovered(initialLockKeys, requiredLockKeys)) {
            throw new LockSetChangedError();
          }

          await this.ticketsScopeService.assertTicketScope(
            auth,
            reloadedTicket,
            { requireActiveOrg: true, manager },
            context,
          );

          validateTicketPatchPermissionsAndTransition({
            actorRole: auth.role!,
            currentStatus: reloadedTicket.status,
            hasTitle: dto.title !== undefined,
            hasDescription: dto.description !== undefined,
            hasPriority: dto.priority !== undefined,
            hasCategory: dto.category !== undefined,
            hasAssignedToId: dto.assignedToId !== undefined,
            hasAssetId: dto.assetId !== undefined,
            nextStatus: dto.status,
          });

          const nextTitle =
            dto.title !== undefined
              ? normalizeRequiredText(dto.title)
              : reloadedTicket.title;
          const nextDescription =
            dto.description !== undefined
              ? normalizeRequiredText(dto.description)
              : reloadedTicket.description;
          const nextPriority = dto.priority ?? reloadedTicket.priority;
          const nextCategory = dto.category ?? reloadedTicket.category;
          const nextStatus = dto.status ?? reloadedTicket.status;
          const nextAssignedToId =
            dto.assignedToId !== undefined
              ? dto.assignedToId
              : reloadedTicket.assignedToId;
          const nextAssetId =
            dto.assetId !== undefined ? dto.assetId : reloadedTicket.assetId;

          if (
            nextAssignedToId !== null &&
            nextAssignedToId !== reloadedTicket.assignedToId
          ) {
            await this.assertValidAssignedTechnician(
              manager,
              nextAssignedToId,
              reloadedTicket.mspId,
            );
          }

          if (nextAssetId !== null && nextAssetId !== reloadedTicket.assetId) {
            await this.assertValidAsset(
              manager,
              nextAssetId,
              reloadedTicket.organizationId,
            );
          }

          const currentSnapshot: TicketUpdateSnapshot = {
            title: reloadedTicket.title,
            description: reloadedTicket.description,
            priority: reloadedTicket.priority,
            category: reloadedTicket.category,
            status: reloadedTicket.status,
            assignedToId: reloadedTicket.assignedToId,
            assetId: reloadedTicket.assetId,
          };

          const nextSnapshot: TicketUpdateSnapshot = {
            title: nextTitle,
            description: nextDescription,
            priority: nextPriority,
            category: nextCategory,
            status: nextStatus,
            assignedToId: nextAssignedToId,
            assetId: nextAssetId,
          };

          const diff = computeTicketUpdateDiff(currentSnapshot, nextSnapshot);

          if (diff.isNoOp) {
            const loaded = await this.loadTicketWithRelations(
              manager,
              reloadedTicket.id,
            );
            return this.toTicketResponseDto(loaded);
          }

          const { resolvedAt, closedAt } = resolveTicketStatusTimestamps({
            currentStatus: reloadedTicket.status,
            nextStatus,
            currentResolvedAt: reloadedTicket.resolvedAt,
            currentClosedAt: reloadedTicket.closedAt,
          });

          reloadedTicket.title = nextSnapshot.title;
          reloadedTicket.description = nextSnapshot.description;
          reloadedTicket.priority = nextSnapshot.priority;
          reloadedTicket.category = nextSnapshot.category;
          reloadedTicket.status = nextSnapshot.status;
          reloadedTicket.assignedToId = nextSnapshot.assignedToId;
          reloadedTicket.assetId = nextSnapshot.assetId;
          reloadedTicket.resolvedAt = resolvedAt;
          reloadedTicket.closedAt = closedAt;

          let savedTicket: Ticket;
          try {
            savedTicket = await ticketRepo.save(reloadedTicket);
          } catch (err: unknown) {
            const mapped = mapTicketPersistenceError(err);
            if (mapped) throw mapped;
            throw err;
          }

          if (diff.changedFields.length > 0) {
            await this.auditService.record(
              {
                action: 'ticket.updated',
                entityType: 'Ticket',
                entityId: savedTicket.id,
                actorUserId: auth.userId,
                organizationId: savedTicket.organizationId,
                metadata: {
                  code: savedTicket.code,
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
                action: 'ticket.status_changed',
                entityType: 'Ticket',
                entityId: savedTicket.id,
                actorUserId: auth.userId,
                organizationId: savedTicket.organizationId,
                metadata: {
                  code: savedTicket.code,
                  previousStatus: currentSnapshot.status,
                  newStatus: nextSnapshot.status,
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
                action: 'ticket.assigned',
                entityType: 'Ticket',
                entityId: savedTicket.id,
                actorUserId: auth.userId,
                organizationId: savedTicket.organizationId,
                metadata: {
                  code: savedTicket.code,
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
                action: 'ticket.unassigned',
                entityType: 'Ticket',
                entityId: savedTicket.id,
                actorUserId: auth.userId,
                organizationId: savedTicket.organizationId,
                metadata: {
                  code: savedTicket.code,
                  previousAssignedToId: currentSnapshot.assignedToId,
                  reason: 'manual_unassign',
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          const loaded = await this.loadTicketWithRelations(
            manager,
            savedTicket.id,
          );
          return this.toTicketResponseDto(loaded);
        });
      },
      { isRetryable: isRetryableTicketError },
    );
  }

  // ─── REMOVE (SOFT DELETE) ──────────────────────────────────────────

  async remove(
    auth: AuthContext,
    ticketId: string,
    context?: TicketRequestContext,
  ): Promise<void> {
    if (
      auth.platformRole === Role.PLATFORM_ADMIN ||
      auth.role !== Role.MSP_ADMIN
    ) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    const initialTicket = await this.ticketsScopeService.resolveTicketAccess(
      auth,
      ticketId,
      { requireActiveOrg: true },
      context,
    );

    const buildLockKeys = (mspId: string, orgId: string): string[] => [
      `org:${mspId}`,
      `org:${orgId}`,
      `ticket:${ticketId}`,
    ];

    const initialLockKeys = buildLockKeys(
      initialTicket.mspId,
      initialTicket.organizationId,
    );

    await runWithTransactionRetry(
      () =>
        this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, initialLockKeys);

          const ticketRepo = manager.getRepository(Ticket);
          const ticket = await ticketRepo.findOne({
            where: { id: ticketId },
            withDeleted: true,
            relations: ['organization'],
          });

          if (!ticket || ticket.deletedAt !== null) {
            throw new NotFoundException(TICKET_NOT_FOUND_MESSAGE);
          }

          const requiredLockKeys = buildLockKeys(
            ticket.mspId,
            ticket.organizationId,
          );
          if (!this.areLockSetsEqual(initialLockKeys, requiredLockKeys)) {
            throw new LockSetChangedError();
          }

          await this.ticketsScopeService.assertTicketScope(
            auth,
            ticket,
            { requireActiveOrg: true, manager },
            context,
          );

          const previousStatus = ticket.status;
          ticket.deletedAt = new Date();
          await ticketRepo.save(ticket);

          await this.auditService.record(
            {
              action: 'ticket.deleted',
              entityType: 'Ticket',
              entityId: ticket.id,
              actorUserId: auth.userId,
              organizationId: ticket.organizationId,
              metadata: {
                code: ticket.code,
                previousStatus,
                assignedToId: ticket.assignedToId,
                requesterId: ticket.requesterId,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );
        }),
      { isRetryable: isRetryableTicketError },
    );
  }

  // ─── LIST COMMENTS ─────────────────────────────────────────────────

  async listComments(
    auth: AuthContext,
    ticketId: string,
    query: ListTicketCommentsQueryDto,
    context?: TicketRequestContext,
  ): Promise<TicketCommentListResponseDto> {
    const ticket = await this.ticketsScopeService.resolveTicketAccess(
      auth,
      ticketId,
      { requireActiveOrg: false },
      context,
    );

    const page = query.page ?? DEFAULT_PAGE;
    const limit = query.limit ?? DEFAULT_LIMIT;

    const qb = this.ticketCommentRepository
      .createQueryBuilder('comment')
      .withDeleted()
      .innerJoin('comment.ticket', 'ticket', 'ticket.deletedAt IS NULL')
      .leftJoinAndSelect('comment.author', 'author')
      .where('comment.ticketId = :ticketId', { ticketId: ticket.id });

    if (isClientRole(auth.role!)) {
      qb.andWhere('comment.isInternal = false');
    }

    qb.orderBy('comment.createdAt', 'ASC').addOrderBy('comment.id', 'ASC');
    qb.skip((page - 1) * limit).take(limit);

    const [comments, total] = await qb.getManyAndCount();
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return {
      items: comments.map((comment) =>
        this.toTicketCommentResponseDto(comment),
      ),
      meta: { page, limit, total, totalPages },
    };
  }

  // ─── ADD COMMENT ───────────────────────────────────────────────────

  async addComment(
    auth: AuthContext,
    ticketId: string,
    dto: CreateTicketCommentDto,
    context?: TicketRequestContext,
  ): Promise<TicketCommentResponseDto> {
    const isInternal = dto.isInternal ?? false;
    const normalizedBody = normalizeRequiredText(dto.body);

    const initialTicket = await this.ticketsScopeService.resolveTicketAccess(
      auth,
      ticketId,
      { requireActiveOrg: true },
      context,
    );

    if (initialTicket.status === TicketStatus.CLOSED) {
      throw new ConflictException(CLOSED_TICKET_NO_COMMENTS_MESSAGE);
    }

    if (isInternal && isClientRole(auth.role!)) {
      throw new ForbiddenException(
        INTERNAL_COMMENT_FORBIDDEN_FOR_CLIENT_MESSAGE,
      );
    }

    const buildLockKeys = (mspId: string, orgId: string): string[] => [
      `org:${mspId}`,
      `org:${orgId}`,
      `ticket:${ticketId}`,
    ];

    const initialLockKeys = buildLockKeys(
      initialTicket.mspId,
      initialTicket.organizationId,
    );

    return runWithTransactionRetry(
      () =>
        this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, initialLockKeys);

          const ticket = await manager.getRepository(Ticket).findOne({
            where: { id: ticketId },
            withDeleted: true,
            relations: ['organization'],
          });

          if (!ticket || ticket.deletedAt !== null) {
            throw new NotFoundException(TICKET_NOT_FOUND_MESSAGE);
          }

          const requiredLockKeys = buildLockKeys(
            ticket.mspId,
            ticket.organizationId,
          );
          if (!this.areLockSetsEqual(initialLockKeys, requiredLockKeys)) {
            throw new LockSetChangedError();
          }

          await this.ticketsScopeService.assertTicketScope(
            auth,
            ticket,
            { requireActiveOrg: true, manager },
            context,
          );

          if (ticket.status === TicketStatus.CLOSED) {
            throw new ConflictException(CLOSED_TICKET_NO_COMMENTS_MESSAGE);
          }

          if (isInternal && isClientRole(auth.role!)) {
            throw new ForbiddenException(
              INTERNAL_COMMENT_FORBIDDEN_FOR_CLIENT_MESSAGE,
            );
          }

          const commentRepo = manager.getRepository(TicketComment);
          const comment = commentRepo.create({
            ticketId: ticket.id,
            organizationId: ticket.organizationId,
            authorUserId: auth.userId,
            body: normalizedBody,
            isInternal,
          });

          const savedComment = await commentRepo.save(comment);

          await this.auditService.record(
            {
              action: 'ticket.comment_added',
              entityType: 'Ticket',
              entityId: ticket.id,
              actorUserId: auth.userId,
              organizationId: ticket.organizationId,
              metadata: {
                code: ticket.code,
                commentId: savedComment.id,
                isInternal: savedComment.isInternal,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );

          const loaded = await this.loadCommentWithAuthor(
            manager,
            savedComment.id,
          );
          return this.toTicketCommentResponseDto(loaded);
        }),
      { isRetryable: isRetryableTicketError },
    );
  }

  // ─── Helpers privados ────────────────────────────────────────────

  private async assertValidRequester(
    manager: EntityManager,
    userId: string,
    clientOrgId: string,
  ): Promise<void> {
    const user = await manager.getRepository(User).findOne({
      where: { id: userId },
      withDeleted: false,
      select: { id: true, isActive: true },
    });

    if (!user || !user.isActive) {
      throw new BadRequestException(REQUESTER_INVALID_MESSAGE);
    }

    const membership = await manager.getRepository(Membership).findOne({
      where: {
        userId,
        organizationId: clientOrgId,
        isActive: true,
        role: In([Role.CLIENT_ADMIN, Role.CLIENT_USER]),
      },
    });

    if (!membership) {
      throw new BadRequestException(REQUESTER_INVALID_MESSAGE);
    }
  }

  private async assertValidAssignedTechnician(
    manager: EntityManager,
    userId: string,
    mspId: string,
  ): Promise<void> {
    const user = await manager.getRepository(User).findOne({
      where: { id: userId },
      withDeleted: false,
      select: { id: true, isActive: true },
    });

    if (!user || !user.isActive) {
      throw new BadRequestException(ASSIGNED_TECHNICIAN_INVALID_MESSAGE);
    }

    const membership = await manager.getRepository(Membership).findOne({
      where: {
        userId,
        organizationId: mspId,
        isActive: true,
        role: In([Role.MSP_ADMIN, Role.MSP_TECHNICIAN]),
      },
    });

    if (!membership) {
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

  private async loadTicketWithRelations(
    manager: EntityManager,
    ticketId: string,
  ): Promise<Ticket> {
    const ticket = await manager
      .getRepository(Ticket)
      .createQueryBuilder('ticket')
      .withDeleted()
      .leftJoinAndSelect('ticket.organization', 'organization')
      .leftJoinAndSelect('ticket.createdBy', 'createdBy')
      .leftJoinAndSelect('ticket.requester', 'requester')
      .leftJoinAndSelect('ticket.assignedTo', 'assignedTo')
      .leftJoinAndSelect('ticket.asset', 'asset')
      .where('ticket.id = :ticketId', { ticketId })
      .andWhere('ticket.deletedAt IS NULL')
      .getOne();

    if (!ticket) {
      throw new NotFoundException(TICKET_NOT_FOUND_MESSAGE);
    }

    return ticket;
  }

  private async loadCommentWithAuthor(
    manager: EntityManager,
    commentId: string,
  ): Promise<TicketComment> {
    const comment = await manager
      .getRepository(TicketComment)
      .createQueryBuilder('comment')
      .withDeleted()
      .innerJoin('comment.ticket', 'ticket', 'ticket.deletedAt IS NULL')
      .leftJoinAndSelect('comment.author', 'author')
      .where('comment.id = :commentId', { commentId })
      .getOne();

    if (!comment) {
      throw new NotFoundException(TICKET_NOT_FOUND_MESSAGE);
    }

    return comment;
  }

  private toTicketResponseDto(ticket: Ticket): TicketResponseDto {
    const org = ticket.organization;
    const createdBy = ticket.createdBy;
    const requester = ticket.requester;
    const assignedTo = ticket.assignedTo;
    const asset = ticket.asset;

    return {
      id: ticket.id,
      organizationId: ticket.organizationId,
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        status: org.status,
      },
      ticketNumber: ticket.ticketNumber,
      code: ticket.code,
      title: ticket.title,
      description: ticket.description,
      status: ticket.status,
      priority: ticket.priority,
      category: ticket.category,
      createdByUserId: ticket.createdByUserId,
      createdBy: {
        id: createdBy.id,
        fullName: createdBy.fullName,
      },
      requesterId: ticket.requesterId,
      requester: requester
        ? {
            id: requester.id,
            fullName: requester.fullName,
          }
        : null,
      assignedToId: ticket.assignedToId,
      assignedTo: assignedTo
        ? {
            id: assignedTo.id,
            fullName: assignedTo.fullName,
          }
        : null,
      assetId: ticket.assetId,
      asset: asset
        ? {
            id: asset.id,
            name: asset.name,
            assetTag: asset.assetTag,
            category: asset.category,
            status: asset.status,
          }
        : null,
      resolvedAt: ticket.resolvedAt ? ticket.resolvedAt.toISOString() : null,
      closedAt: ticket.closedAt ? ticket.closedAt.toISOString() : null,
      createdAt: ticket.createdAt.toISOString(),
      updatedAt: ticket.updatedAt.toISOString(),
    };
  }

  private toTicketCommentResponseDto(
    comment: TicketComment,
  ): TicketCommentResponseDto {
    return {
      id: comment.id,
      ticketId: comment.ticketId,
      organizationId: comment.organizationId,
      authorUserId: comment.authorUserId,
      author: {
        id: comment.author.id,
        fullName: comment.author.fullName,
      },
      body: comment.body,
      isInternal: comment.isInternal,
      createdAt: comment.createdAt.toISOString(),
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
