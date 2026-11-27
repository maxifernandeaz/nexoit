import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import { Role } from '../../database/entities/enums.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { ListUsersQueryDto } from './dto/list-users-query.dto.js';
import { TargetOrganizationQueryDto } from './dto/target-organization-query.dto.js';
import {
  UserListResponseDto,
  UserMemberResponseDto,
} from './dto/user-response.dto.js';
import {
  UserRequestContext,
  UserScopeService,
} from './user-scope.service.js';
import {
  ACCESS_DENIED_MESSAGE,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  USER_NOT_FOUND_MESSAGE,
  escapeLikePattern,
} from './users.constants.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Membership)
    private readonly membershipRepository: Repository<Membership>,
    private readonly userScopeService: UserScopeService,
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
