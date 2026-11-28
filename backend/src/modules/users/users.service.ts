import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import { acquireAdvisoryLocks } from '../../common/utils/advisory-lock.util.js';
import { runWithTransactionRetry } from '../../common/utils/transaction-retry.util.js';
import { OrganizationType, Role } from '../../database/entities/enums.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { ListUsersQueryDto } from './dto/list-users-query.dto.js';
import { TargetOrganizationQueryDto } from './dto/target-organization-query.dto.js';
import {
  UpdateMembershipDto,
  validateUpdateMembershipPayload,
} from './dto/update-membership.dto.js';
import {
  UserListResponseDto,
  UserMemberResponseDto,
} from './dto/user-response.dto.js';
import {
  UserRequestContext,
  UserScopeService,
} from './user-scope.service.js';
import { UserSessionRevocationService } from './user-session-revocation.service.js';
import {
  ACCESS_DENIED_MESSAGE,
  CANNOT_SELF_MODIFY_MEMBERSHIP_MESSAGE,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  LAST_MSP_ADMIN_MESSAGE,
  USER_NOT_FOUND_MESSAGE,
  escapeLikePattern,
} from './users.constants.js';
import { isRetryableUserError } from './users.errors.js';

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
    private readonly auditService: AuditService,
  ) {}

  async list(
    auth: AuthContext,
    query: ListUsersQueryDto,
    context?: UserRequestContext,
  ): Promise<UserListResponseDto> {
    const { actorRole, targetOrg } = await this.userScopeService.resolveForUsers(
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
    const { actorRole, targetOrg } = await this.userScopeService.resolveForUsers(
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
