import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcrypt';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import { acquireAdvisoryLocks } from '../../common/utils/advisory-lock.util.js';
import { runWithTransactionRetry } from '../../common/utils/transaction-retry.util.js';
import { Asset } from '../../database/entities/asset.entity.js';
import {
  MaintenanceStatus,
  OrganizationType,
  Role,
  TicketStatus,
} from '../../database/entities/enums.js';
import { MaintenanceTask } from '../../database/entities/maintenance-task.entity.js';
import { Ticket } from '../../database/entities/ticket.entity.js';
import { Invitation } from '../../database/entities/invitation.entity.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { PasswordPolicyService } from '../auth/password-policy.service.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { ListUsersQueryDto } from './dto/list-users-query.dto.js';
import { TargetOrganizationQueryDto } from './dto/target-organization-query.dto.js';
import {
  UpdateMembershipDto,
  validateUpdateMembershipPayload,
} from './dto/update-membership.dto.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import {
  UpdateProfileResponseDto,
  UserListResponseDto,
  UserMemberResponseDto,
} from './dto/user-response.dto.js';
import { UserRequestContext, UserScopeService } from './user-scope.service.js';
import { UserSessionRevocationService } from './user-session-revocation.service.js';
import {
  ACCESS_DENIED_MESSAGE,
  CANNOT_SELF_DELETE_MESSAGE,
  CANNOT_SELF_MODIFY_MEMBERSHIP_MESSAGE,
  CURRENT_PASSWORD_INCORRECT_MESSAGE,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  INVALID_CREDENTIALS_MESSAGE,
  LAST_MSP_ADMIN_MESSAGE,
  NEW_PASSWORD_SAME_AS_CURRENT_MESSAGE,
  USER_HAS_EXTERNAL_MEMBERSHIPS_MESSAGE,
  USER_NOT_FOUND_MESSAGE,
  escapeLikePattern,
} from './users.constants.js';
import { LockSetChangedError, isRetryableUserError } from './users.errors.js';

const BCRYPT_ROUNDS = 12;

@Injectable()
export class UsersService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Membership)
    private readonly membershipRepository: Repository<Membership>,
    private readonly userScopeService: UserScopeService,
    private readonly userSessionRevocationService: UserSessionRevocationService,
    private readonly passwordPolicyService: PasswordPolicyService,
    private readonly auditService: AuditService,
  ) {}

  async list(
    auth: AuthContext,
    query: ListUsersQueryDto,
    context?: UserRequestContext,
  ): Promise<UserListResponseDto> {
    const { actorRole, targetOrg } =
      await this.userScopeService.resolveForUsers(
        auth,
        query.organizationId,
        { requireActive: false },
        context,
      );

    if (
      actorRole === Role.CLIENT_ADMIN &&
      query.role !== undefined &&
      query.role !== Role.CLIENT_USER
    ) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    const page = query.page ?? DEFAULT_PAGE;
    const limit = query.limit ?? DEFAULT_LIMIT;

    const qb = this.membershipRepository
      .createQueryBuilder('membership')
      .innerJoinAndSelect('membership.user', 'user', 'user.deletedAt IS NULL')
      .where('membership.organizationId = :organizationId', {
        organizationId: targetOrg.id,
      });

    if (actorRole === Role.CLIENT_ADMIN) {
      qb.andWhere('membership.role = :clientUserRole', {
        clientUserRole: Role.CLIENT_USER,
      });
    } else if (query.role !== undefined) {
      qb.andWhere('membership.role = :role', { role: query.role });
    }

    if (query.isActive !== undefined) {
      qb.andWhere('membership.isActive = :isActive', {
        isActive: query.isActive,
      });
    }

    if (query.search) {
      const escaped = escapeLikePattern(query.search);
      qb.andWhere(
        "(user.fullName ILIKE :searchPattern ESCAPE '\\' OR user.email ILIKE :searchPattern ESCAPE '\\')",
        { searchPattern: `%${escaped}%` },
      );
    }

    qb.orderBy('user.fullName', 'ASC')
      .addOrderBy('user.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit);

    const [memberships, total] = await qb.getManyAndCount();
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return {
      items: memberships.map((membership) =>
        this.toMemberResponseDto(membership.user, membership),
      ),
      meta: {
        page,
        limit,
        total,
        totalPages,
      },
    };
  }

  async findOne(
    auth: AuthContext,
    userId: string,
    query: TargetOrganizationQueryDto,
    context?: UserRequestContext,
  ): Promise<UserMemberResponseDto> {
    const { actorRole, targetOrg } =
      await this.userScopeService.resolveForUsers(
        auth,
        query.organizationId,
        { requireActive: false },
        context,
      );

    const membership = await this.membershipRepository
      .createQueryBuilder('membership')
      .innerJoinAndSelect('membership.user', 'user', 'user.deletedAt IS NULL')
      .where('membership.organizationId = :organizationId', {
        organizationId: targetOrg.id,
      })
      .andWhere('membership.userId = :userId', { userId })
      .getOne();

    if (!membership) {
      const existingUser = await this.userRepository.findOne({
        where: { id: userId },
        withDeleted: false,
      });

      if (existingUser) {
        await this.userScopeService.recordCrossTenantDenied(
          auth,
          'User',
          userId,
          context,
        );
      }

      throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
    }

    if (
      actorRole === Role.CLIENT_ADMIN &&
      membership.role !== Role.CLIENT_USER
    ) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    return this.toMemberResponseDto(membership.user, membership);
  }

  async updateMembership(
    auth: AuthContext,
    targetUserId: string,
    dto: UpdateMembershipDto,
    context?: UserRequestContext,
  ): Promise<UserMemberResponseDto> {
    validateUpdateMembershipPayload(dto);

    const initialScope = await this.userScopeService.resolveForUsers(
      auth,
      dto.organizationId,
      { requireActive: true },
      context,
    );

    if (targetUserId === auth.userId) {
      throw new ConflictException(CANNOT_SELF_MODIFY_MEMBERSHIP_MESSAGE);
    }

    const lockKeys = [
      `org:${initialScope.targetOrg.id}`,
      `user:${targetUserId}`,
    ];
    if (
      initialScope.targetOrg.type === OrganizationType.CLIENT &&
      initialScope.targetOrg.mspId
    ) {
      lockKeys.push(`org:${initialScope.targetOrg.mspId}`);
    }

    return runWithTransactionRetry(
      () =>
        this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, lockKeys);

          const { actorRole, targetOrg } =
            await this.userScopeService.resolveForUsers(
              auth,
              dto.organizationId,
              { requireActive: true, manager },
              context,
            );

          const membershipRepo = manager.getRepository(Membership);
          const membership = await membershipRepo
            .createQueryBuilder('membership')
            .innerJoinAndSelect(
              'membership.user',
              'user',
              'user.deletedAt IS NULL',
            )
            .where('membership.organizationId = :organizationId', {
              organizationId: targetOrg.id,
            })
            .andWhere('membership.userId = :userId', { userId: targetUserId })
            .getOne();

          if (!membership) {
            const existingUser = await manager.getRepository(User).findOne({
              where: { id: targetUserId },
              withDeleted: false,
            });

            if (existingUser) {
              await this.userScopeService.recordCrossTenantDenied(
                auth,
                'User',
                targetUserId,
                context,
              );
            }

            throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
          }

          if (
            actorRole === Role.CLIENT_ADMIN &&
            membership.role !== Role.CLIENT_USER
          ) {
            throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
          }

          if (dto.role !== undefined) {
            this.userScopeService.assertRoleOperationAllowed(
              actorRole,
              targetOrg,
              dto.role,
            );
          }

          const roleChanged =
            dto.role !== undefined && dto.role !== membership.role;
          const isActiveChanged =
            dto.isActive !== undefined && dto.isActive !== membership.isActive;

          if (!roleChanged && !isActiveChanged) {
            return this.toMemberResponseDto(membership.user, membership);
          }

          const nextRole = dto.role ?? membership.role;
          const nextIsActive = dto.isActive ?? membership.isActive;
          const losesActiveMspAdmin =
            targetOrg.type === OrganizationType.MSP &&
            membership.role === Role.MSP_ADMIN &&
            membership.isActive &&
            (nextRole !== Role.MSP_ADMIN || !nextIsActive);

          if (losesActiveMspAdmin) {
            const otherActiveAdmins = await membershipRepo
              .createQueryBuilder('m')
              .innerJoin(
                'm.user',
                'u',
                'u.deletedAt IS NULL AND u.isActive = true',
              )
              .where('m.organizationId = :orgId', { orgId: targetOrg.id })
              .andWhere('m.role = :role', { role: Role.MSP_ADMIN })
              .andWhere('m.isActive = true')
              .andWhere('m.userId != :targetUserId', { targetUserId })
              .getCount();

            if (otherActiveAdmins === 0) {
              throw new ConflictException(LAST_MSP_ADMIN_MESSAGE);
            }
          }

          const previousRole = membership.role;
          if (roleChanged && dto.role !== undefined) {
            membership.role = dto.role;
          }
          if (isActiveChanged && dto.isActive !== undefined) {
            membership.isActive = dto.isActive;
          }

          const savedMembership = await membershipRepo.save(membership);

          if (roleChanged) {
            await this.auditService.record(
              {
                action: 'membership.role_changed',
                entityType: 'Membership',
                entityId: savedMembership.id,
                actorUserId: auth.userId,
                organizationId: targetOrg.id,
                metadata: {
                  targetUserId,
                  previousRole,
                  newRole: savedMembership.role,
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          if (isActiveChanged && !savedMembership.isActive) {
            await this.auditService.record(
              {
                action: 'membership.deactivated',
                entityType: 'Membership',
                entityId: savedMembership.id,
                actorUserId: auth.userId,
                organizationId: targetOrg.id,
                metadata: {
                  targetUserId,
                  role: savedMembership.role,
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );

            if (targetOrg.type === OrganizationType.CLIENT) {
              await this.unassignAssetsForUserInOrganizations(
                manager,
                auth,
                targetUserId,
                [targetOrg.id],
                'membership_deactivated',
                context,
              );
            }

            if (targetOrg.type === OrganizationType.MSP) {
              await this.unassignTicketsForUserInMsp(
                manager,
                auth,
                targetUserId,
                targetOrg.id,
                'membership_deactivated',
                context,
              );
              await this.unassignMaintenanceTasksForUserInMsp(
                manager,
                auth,
                targetUserId,
                targetOrg.id,
                'membership_deactivated',
                context,
              );
            }

            const affectedOrgIds = await this.resolveAffectedOrganizationIds(
              manager,
              targetUserId,
              targetOrg,
            );
            await this.userSessionRevocationService.revokeForUserInOrganizations(
              manager,
              targetUserId,
              affectedOrgIds,
            );
          } else if (isActiveChanged && savedMembership.isActive) {
            await this.auditService.record(
              {
                action: 'membership.reactivated',
                entityType: 'Membership',
                entityId: savedMembership.id,
                actorUserId: auth.userId,
                organizationId: targetOrg.id,
                metadata: {
                  targetUserId,
                  role: savedMembership.role,
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          return this.toMemberResponseDto(membership.user, savedMembership);
        }),
      { isRetryable: isRetryableUserError },
    );
  }

  private async resolveAffectedOrganizationIds(
    manager: Repository<Membership>['manager'],
    targetUserId: string,
    targetOrg: Organization,
  ): Promise<string[]> {
    const membershipRepo = manager.getRepository(Membership);

    if (targetOrg.type === OrganizationType.CLIENT) {
      if (targetOrg.mspId) {
        const activeMspMembership = await membershipRepo.findOne({
          where: {
            userId: targetUserId,
            organizationId: targetOrg.mspId,
            isActive: true,
          },
        });
        if (activeMspMembership) {
          return [];
        }
      }
      return [targetOrg.id];
    }

    const clientOrgs = await manager.getRepository(Organization).find({
      where: {
        mspId: targetOrg.id,
        type: OrganizationType.CLIENT,
      },
      withDeleted: false,
      select: { id: true },
    });

    if (clientOrgs.length === 0) {
      return [targetOrg.id];
    }

    const clientIds = clientOrgs.map((org) => org.id);
    const activeDirectClientMemberships = await membershipRepo.find({
      where: {
        userId: targetUserId,
        organizationId: In(clientIds),
        isActive: true,
      },
      select: { organizationId: true },
    });

    const directActiveSet = new Set(
      activeDirectClientMemberships.map((m) => m.organizationId),
    );

    return [
      targetOrg.id,
      ...clientIds.filter((clientId) => !directActiveSet.has(clientId)),
    ];
  }

  async remove(
    auth: AuthContext,
    targetUserId: string,
    query: TargetOrganizationQueryDto,
    context?: UserRequestContext,
  ): Promise<void> {
    const initialScope = await this.userScopeService.resolveForUsers(
      auth,
      query.organizationId,
      { requireActive: true },
      context,
    );

    if (targetUserId === auth.userId) {
      throw new ConflictException(CANNOT_SELF_DELETE_MESSAGE);
    }

    const initialTargetUser = await this.userRepository.findOne({
      where: { id: targetUserId },
      withDeleted: false,
      select: { id: true, email: true },
    });

    if (!initialTargetUser) {
      throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
    }

    const normalizedEmail = initialTargetUser.email.trim().toLowerCase();
    const lockKeys = [
      `org:${initialScope.targetOrg.id}`,
      `user:${targetUserId}`,
      `email:${normalizedEmail}`,
    ];
    if (
      initialScope.targetOrg.type === OrganizationType.CLIENT &&
      initialScope.targetOrg.mspId
    ) {
      lockKeys.push(`org:${initialScope.targetOrg.mspId}`);
    }

    await runWithTransactionRetry(
      () =>
        this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, lockKeys);

          const { actorRole, targetOrg } =
            await this.userScopeService.resolveForUsers(
              auth,
              query.organizationId,
              { requireActive: true, manager },
              context,
            );

          const userRepo = manager.getRepository(User);
          const targetUser = await userRepo.findOne({
            where: { id: targetUserId },
            withDeleted: false,
          });

          if (!targetUser) {
            throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
          }

          if (targetUser.email.trim().toLowerCase() !== normalizedEmail) {
            throw new LockSetChangedError();
          }

          const membershipRepo = manager.getRepository(Membership);
          const targetMembership = await membershipRepo.findOne({
            where: {
              userId: targetUserId,
              organizationId: targetOrg.id,
            },
          });

          if (!targetMembership) {
            await this.userScopeService.recordCrossTenantDenied(
              auth,
              'User',
              targetUserId,
              context,
            );
            throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
          }

          if (
            actorRole === Role.CLIENT_ADMIN &&
            targetMembership.role !== Role.CLIENT_USER
          ) {
            throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
          }

          const allMemberships = await membershipRepo.find({
            where: { userId: targetUserId },
          });

          const mspId =
            targetOrg.type === OrganizationType.MSP
              ? targetOrg.id
              : targetOrg.mspId;

          const inScopeOrgIds = await this.resolveInScopeOrganizationIds(
            manager,
            actorRole,
            targetOrg,
            mspId,
          );

          const hasExternalMemberships = allMemberships.some(
            (m) => !inScopeOrgIds.has(m.organizationId),
          );
          if (hasExternalMemberships) {
            throw new ConflictException(USER_HAS_EXTERNAL_MEMBERSHIPS_MESSAGE);
          }

          if (mspId) {
            const isActiveMspAdmin = allMemberships.some(
              (m) =>
                m.organizationId === mspId &&
                m.role === Role.MSP_ADMIN &&
                m.isActive,
            );

            if (isActiveMspAdmin) {
              const otherActiveAdmins = await membershipRepo
                .createQueryBuilder('m')
                .innerJoin(
                  'm.user',
                  'u',
                  'u.deletedAt IS NULL AND u.isActive = true',
                )
                .where('m.organizationId = :mspId', { mspId })
                .andWhere('m.role = :role', { role: Role.MSP_ADMIN })
                .andWhere('m.isActive = true')
                .andWhere('m.userId != :targetUserId', { targetUserId })
                .getCount();

              if (otherActiveAdmins === 0) {
                throw new ConflictException(LAST_MSP_ADMIN_MESSAGE);
              }
            }
          }

          const now = new Date();
          const activeInScopeMemberships = allMemberships.filter(
            (m) => inScopeOrgIds.has(m.organizationId) && m.isActive,
          );

          if (activeInScopeMemberships.length > 0) {
            await membershipRepo.update(
              { id: In(activeInScopeMemberships.map((m) => m.id)) },
              { isActive: false },
            );
          }

          await this.unassignAssetsForUserInOrganizations(
            manager,
            auth,
            targetUserId,
            Array.from(inScopeOrgIds),
            'user_deleted',
            context,
          );

          if (mspId && inScopeOrgIds.has(mspId)) {
            await this.unassignTicketsForUserInMsp(
              manager,
              auth,
              targetUserId,
              mspId,
              'user_deleted',
              context,
            );
            await this.unassignMaintenanceTasksForUserInMsp(
              manager,
              auth,
              targetUserId,
              mspId,
              'user_deleted',
              context,
            );
          }

          await manager
            .getRepository(Invitation)
            .createQueryBuilder()
            .update(Invitation)
            .set({ revokedAt: now })
            .where('email = :email', { email: normalizedEmail })
            .andWhere('acceptedAt IS NULL')
            .andWhere('revokedAt IS NULL')
            .execute();

          targetUser.isActive = false;
          targetUser.deletedAt = now;
          targetUser.sessionVersion += 1;
          await userRepo.save(targetUser);

          await this.userSessionRevocationService.revokeAllForUser(
            manager,
            targetUserId,
          );

          await this.auditService.record(
            {
              action: 'user.deleted',
              entityType: 'User',
              entityId: targetUser.id,
              actorUserId: auth.userId,
              organizationId: targetOrg.id,
              metadata: {
                email: targetUser.email,
                sessionVersion: targetUser.sessionVersion,
                deactivatedMembershipIds: activeInScopeMemberships.map(
                  (m) => m.id,
                ),
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );
        }),
      { isRetryable: isRetryableUserError },
    );
  }

  private async resolveInScopeOrganizationIds(
    manager: Repository<Membership>['manager'],
    actorRole: Role,
    targetOrg: Organization,
    mspId: string | null,
  ): Promise<Set<string>> {
    if (actorRole === Role.CLIENT_ADMIN || !mspId) {
      return new Set([targetOrg.id]);
    }

    const mspClientOrgs = await manager.getRepository(Organization).find({
      where: {
        mspId,
        type: OrganizationType.CLIENT,
      },
      withDeleted: false,
      select: { id: true },
    });

    return new Set([mspId, ...mspClientOrgs.map((org) => org.id)]);
  }

  private async unassignAssetsForUserInOrganizations(
    manager: EntityManager,
    auth: AuthContext,
    targetUserId: string,
    organizationIds: string[],
    reason: 'user_deleted' | 'membership_deactivated',
    context?: UserRequestContext,
  ): Promise<void> {
    if (organizationIds.length === 0) {
      return;
    }

    const assetRepo = manager.getRepository(Asset);
    const assignedAssets = await assetRepo.find({
      where: {
        assignedUserId: targetUserId,
        organizationId: In(organizationIds),
      },
      withDeleted: false,
      order: { id: 'ASC' },
    });

    if (assignedAssets.length === 0) {
      return;
    }

    await assetRepo.update(
      { id: In(assignedAssets.map((asset) => asset.id)) },
      { assignedUserId: null },
    );

    for (const asset of assignedAssets) {
      await this.auditService.record(
        {
          action: 'asset.unassigned',
          entityType: 'Asset',
          entityId: asset.id,
          actorUserId: auth.userId,
          organizationId: asset.organizationId,
          metadata: {
            previousAssignedUserId: targetUserId,
            reason,
          },
          ipAddress: context?.ipAddress ?? null,
          userAgent: context?.userAgent ?? null,
        },
        manager,
      );
    }
  }

  private async unassignTicketsForUserInMsp(
    manager: EntityManager,
    auth: AuthContext,
    targetUserId: string,
    mspId: string,
    reason: 'user_deleted' | 'membership_deactivated',
    context?: UserRequestContext,
  ): Promise<void> {
    const ticketRepo = manager.getRepository(Ticket);
    const assignedTickets = await ticketRepo.find({
      where: {
        mspId,
        assignedToId: targetUserId,
      },
      withDeleted: false,
      order: { id: 'ASC' },
    });

    const eligibleTickets = assignedTickets.filter(
      (ticket) => ticket.status !== TicketStatus.CLOSED,
    );

    if (eligibleTickets.length === 0) {
      return;
    }

    await ticketRepo.update(
      { id: In(eligibleTickets.map((ticket) => ticket.id)) },
      { assignedToId: null },
    );

    for (const ticket of eligibleTickets) {
      await this.auditService.record(
        {
          action: 'ticket.unassigned',
          entityType: 'Ticket',
          entityId: ticket.id,
          actorUserId: auth.userId,
          organizationId: ticket.organizationId,
          metadata: {
            code: ticket.code,
            previousAssignedToId: targetUserId,
            reason,
          },
          ipAddress: context?.ipAddress ?? null,
          userAgent: context?.userAgent ?? null,
        },
        manager,
      );
    }
  }

  private async unassignMaintenanceTasksForUserInMsp(
    manager: EntityManager,
    auth: AuthContext,
    targetUserId: string,
    mspId: string,
    reason: 'user_deleted' | 'membership_deactivated',
    context?: UserRequestContext,
  ): Promise<void> {
    const maintenanceRepo = manager.getRepository(MaintenanceTask);
    const eligibleTasks = await maintenanceRepo.find({
      where: {
        mspId,
        assignedToId: targetUserId,
        status: In([
          MaintenanceStatus.SCHEDULED,
          MaintenanceStatus.IN_PROGRESS,
        ]),
      },
      withDeleted: false,
      order: { id: 'ASC' },
    });

    if (eligibleTasks.length === 0) {
      return;
    }

    await maintenanceRepo.update(
      { id: In(eligibleTasks.map((task) => task.id)) },
      { assignedToId: null },
    );

    for (const task of eligibleTasks) {
      await this.auditService.record(
        {
          action: 'maintenance.unassigned',
          entityType: 'MaintenanceTask',
          entityId: task.id,
          actorUserId: auth.userId,
          organizationId: task.organizationId,
          metadata: {
            code: task.code,
            previousAssignedToId: targetUserId,
            reason,
          },
          ipAddress: context?.ipAddress ?? null,
          userAgent: context?.userAgent ?? null,
        },
        manager,
      );
    }
  }

  async updateProfile(
    auth: AuthContext,
    dto: UpdateProfileDto,
    context?: UserRequestContext,
  ): Promise<UpdateProfileResponseDto> {
    const normalizedFullName = dto.fullName.trim();

    return runWithTransactionRetry(
      () =>
        this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, [`user:${auth.userId}`]);

          const userRepo = manager.getRepository(User);
          const user = await userRepo.findOne({
            where: { id: auth.userId, isActive: true },
            withDeleted: false,
          });

          if (!user) {
            throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
          }

          if (user.fullName === normalizedFullName) {
            return this.toUpdateProfileResponseDto(user);
          }

          const previousFullName = user.fullName;
          user.fullName = normalizedFullName;
          const savedUser = await userRepo.save(user);

          await this.auditService.record(
            {
              action: 'user.profile_updated',
              entityType: 'User',
              entityId: savedUser.id,
              actorUserId: auth.userId,
              organizationId: auth.orgId ?? null,
              metadata: {
                previousFullName,
                newFullName: savedUser.fullName,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );

          return this.toUpdateProfileResponseDto(savedUser);
        }),
      { isRetryable: isRetryableUserError },
    );
  }

  async changePassword(
    auth: AuthContext,
    dto: ChangePasswordDto,
    context?: UserRequestContext,
  ): Promise<{ message: string }> {
    const user = await this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.id = :userId', { userId: auth.userId })
      .andWhere('user.deletedAt IS NULL')
      .andWhere('user.isActive = true')
      .getOne();

    if (!user) {
      throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
    }

    const currentMatches = await bcrypt.compare(
      dto.currentPassword,
      user.passwordHash,
    );

    if (!currentMatches) {
      await this.auditService.record({
        action: 'user.password_change_failed',
        entityType: 'User',
        entityId: user.id,
        actorUserId: auth.userId,
        organizationId: auth.orgId ?? null,
        metadata: {
          reason: 'invalid_current_password',
        },
        ipAddress: context?.ipAddress ?? null,
        userAgent: context?.userAgent ?? null,
      });

      throw new UnauthorizedException(CURRENT_PASSWORD_INCORRECT_MESSAGE);
    }

    if (dto.newPassword === dto.currentPassword) {
      throw new BadRequestException(NEW_PASSWORD_SAME_AS_CURRENT_MESSAGE);
    }

    this.passwordPolicyService.assertValid(dto.newPassword, {
      email: user.email,
      fullName: user.fullName,
    });

    const newPasswordHash = await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS);
    const expectedPasswordHash = user.passwordHash;
    const expectedSessionVersion = user.sessionVersion;

    await runWithTransactionRetry(
      () =>
        this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, [`user:${auth.userId}`]);

          const userRepo = manager.getRepository(User);
          const freshUser = await userRepo
            .createQueryBuilder('user')
            .addSelect('user.passwordHash')
            .where('user.id = :userId', { userId: auth.userId })
            .andWhere('user.deletedAt IS NULL')
            .getOne();

          if (!freshUser || !freshUser.isActive) {
            throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
          }

          if (
            freshUser.passwordHash !== expectedPasswordHash ||
            freshUser.sessionVersion !== expectedSessionVersion
          ) {
            throw new ConflictException(
              'El estado de la cuenta cambió durante el cambio de contraseña; intentá nuevamente',
            );
          }

          freshUser.passwordHash = newPasswordHash;
          freshUser.sessionVersion += 1;
          await userRepo.save(freshUser);

          await this.userSessionRevocationService.revokeAllForUser(
            manager,
            auth.userId,
          );

          await this.auditService.record(
            {
              action: 'user.password_changed',
              entityType: 'User',
              entityId: freshUser.id,
              actorUserId: auth.userId,
              organizationId: auth.orgId ?? null,
              metadata: {
                sessionVersion: freshUser.sessionVersion,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );
        }),
      { isRetryable: isRetryableUserError },
    );

    return { message: 'Contraseña actualizada correctamente' };
  }

  private toUpdateProfileResponseDto(user: User): UpdateProfileResponseDto {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      platformRole: user.platformRole,
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  private toMemberResponseDto(
    user: User,
    membership: Membership,
  ): UserMemberResponseDto {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      userIsActive: user.isActive,
      membership: {
        id: membership.id,
        organizationId: membership.organizationId,
        role: membership.role,
        isActive: membership.isActive,
        createdAt: membership.createdAt.toISOString(),
        updatedAt: membership.updatedAt.toISOString(),
      },
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }
}
