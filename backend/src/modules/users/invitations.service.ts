import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource, EntityManager, Repository } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import { acquireAdvisoryLocks } from '../../common/utils/advisory-lock.util.js';
import { runWithTransactionRetry } from '../../common/utils/transaction-retry.util.js';
import {
  OrganizationStatus,
  Role,
} from '../../database/entities/enums.js';
import { Invitation } from '../../database/entities/invitation.entity.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { CreateInvitationDto } from './dto/create-invitation.dto.js';
import {
  CreateInvitationResponseDto,
  InvitationListResponseDto,
  InvitationResponseDto,
} from './dto/invitation-response.dto.js';
import { ListInvitationsQueryDto } from './dto/list-invitations-query.dto.js';
import {
  UserRequestContext,
  UserScopeService,
} from './user-scope.service.js';
import {
  DEFAULT_INVITATION_TTL_HOURS,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  INVITATION_NOT_FOUND_MESSAGE,
  INVITATION_TOKEN_BYTES,
  type InvitationStatus,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  ORGANIZATION_SUSPENDED_MESSAGE,
  ACCESS_DENIED_MESSAGE,
} from './users.constants.js';
import { isRetryableUserError } from './users.errors.js';

@Injectable()
export class InvitationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    @InjectRepository(Invitation)
    private readonly invitationRepository: Repository<Invitation>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Membership)
    private readonly membershipRepository: Repository<Membership>,
    private readonly userScopeService: UserScopeService,
    private readonly auditService: AuditService,
  ) {}

  async create(
    auth: AuthContext,
    dto: CreateInvitationDto,
    context?: UserRequestContext,
  ): Promise<CreateInvitationResponseDto> {
    const normalizedEmail = dto.email.trim().toLowerCase();

    const { actorRole, targetOrg } =
      await this.userScopeService.resolveForInvitations(
        auth,
        dto.organizationId,
        { requireActive: true },
        context,
      );

    this.userScopeService.assertRoleOperationAllowed(
      actorRole,
      targetOrg,
      dto.role,
    );

    await this.assertInvitableUserAndMembership(
      normalizedEmail,
      targetOrg.id,
      this.userRepository,
      this.membershipRepository,
    );

    const ttlHours = this.getInvitationTtlHours();

    return runWithTransactionRetry(
      () =>
        this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, [
            `org:${targetOrg.id}`,
            `email:${normalizedEmail}`,
          ]);

          const scoped = await this.userScopeService.resolveForInvitations(
            auth,
            targetOrg.id,
            { requireActive: true, manager },
            context,
          );
          this.userScopeService.assertRoleOperationAllowed(
            scoped.actorRole,
            scoped.targetOrg,
            dto.role,
          );

          const orgRepo = manager.getRepository(Organization);
          const freshOrg = await orgRepo.findOne({
            where: { id: scoped.targetOrg.id },
            withDeleted: false,
          });
          if (!freshOrg) {
            throw new ConflictException(ORGANIZATION_NOT_FOUND_MESSAGE);
          }
          if (freshOrg.status !== OrganizationStatus.ACTIVE) {
            throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
          }

          await this.assertInvitableUserAndMembership(
            normalizedEmail,
            freshOrg.id,
            manager.getRepository(User),
            manager.getRepository(Membership),
          );

          const now = new Date();
          const invitationRepo = manager.getRepository(Invitation);

          await invitationRepo
            .createQueryBuilder()
            .update(Invitation)
            .set({ revokedAt: now })
            .where('organizationId = :organizationId', {
              organizationId: freshOrg.id,
            })
            .andWhere('email = :email', { email: normalizedEmail })
            .andWhere('acceptedAt IS NULL')
            .andWhere('revokedAt IS NULL')
            .execute();

          const rawToken = randomBytes(INVITATION_TOKEN_BYTES).toString(
            'base64url',
          );
          const tokenHash = this.hashToken(rawToken);
          const expiresAt = new Date(now.getTime() + ttlHours * 3600 * 1000);

          const invitation = invitationRepo.create({
            email: normalizedEmail,
            organizationId: freshOrg.id,
            role: dto.role,
            tokenHash,
            invitedById: auth.userId,
            expiresAt,
            acceptedAt: null,
            revokedAt: null,
          });

          const saved = await invitationRepo.save(invitation);

          await this.auditService.record(
            {
              action: 'invitation.created',
              entityType: 'Invitation',
              entityId: saved.id,
              actorUserId: auth.userId,
              organizationId: freshOrg.id,
              metadata: {
                role: dto.role,
                emailHash: this.hashEmail(normalizedEmail),
                expiresAt: expiresAt.toISOString(),
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );

          return {
            ...this.toResponseDto(saved, now),
            invitationToken: rawToken,
          };
        }),
      { isRetryable: isRetryableUserError },
    );
  }

  async list(
    auth: AuthContext,
    query: ListInvitationsQueryDto,
    context?: UserRequestContext,
  ): Promise<InvitationListResponseDto> {
    const { actorRole, targetOrg } =
      await this.userScopeService.resolveForInvitations(
        auth,
        query.organizationId,
        { requireActive: false },
        context,
      );

    const page = query.page ?? DEFAULT_PAGE;
    const limit = query.limit ?? DEFAULT_LIMIT;
    const now = new Date();

    const qb = this.invitationRepository
      .createQueryBuilder('inv')
      .where('inv.organizationId = :organizationId', {
        organizationId: targetOrg.id,
      });

    if (actorRole === Role.CLIENT_ADMIN) {
      qb.andWhere('inv.role = :clientUserRole', {
        clientUserRole: Role.CLIENT_USER,
      });
    }

    if (query.status) {
      this.applyStatusFilter(qb, query.status, now);
    }

    qb.orderBy('inv.createdAt', 'DESC')
      .addOrderBy('inv.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit);

    const [items, total] = await qb.getManyAndCount();
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return {
      items: items.map((item) => this.toResponseDto(item, now)),
      meta: {
        page,
        limit,
        total,
        totalPages,
      },
    };
  }

  async revoke(
    auth: AuthContext,
    invitationId: string,
    context?: UserRequestContext,
  ): Promise<InvitationResponseDto> {
    if (
      auth.platformRole !== Role.PLATFORM_ADMIN &&
      auth.role !== Role.MSP_ADMIN &&
      auth.role !== Role.CLIENT_ADMIN
    ) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    const preloaded = await this.invitationRepository.findOne({
      where: { id: invitationId },
      relations: { organization: true },
    });

    if (!preloaded || !preloaded.organization || preloaded.organization.deletedAt !== null) {
      throw new NotFoundException(INVITATION_NOT_FOUND_MESSAGE);
    }

    await this.assertRevokeScopeAndRole(auth, preloaded, context);

    return runWithTransactionRetry(
      () =>
        this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, [
            `org:${preloaded.organizationId}`,
            `email:${preloaded.email}`,
          ]);

          const invRepo = manager.getRepository(Invitation);
          const invitation = await invRepo.findOne({
            where: { id: invitationId },
            relations: { organization: true },
          });

          if (
            !invitation ||
            !invitation.organization ||
            invitation.organization.deletedAt !== null
          ) {
            throw new NotFoundException(INVITATION_NOT_FOUND_MESSAGE);
          }

          await this.assertRevokeScopeAndRole(
            auth,
            invitation,
            context,
            manager,
          );

          if (invitation.organization.status !== OrganizationStatus.ACTIVE) {
            throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
          }

          const now = new Date();

          if (invitation.revokedAt !== null) {
            return this.toResponseDto(invitation, now);
          }

          if (invitation.acceptedAt !== null) {
            throw new ConflictException('La invitación ya fue aceptada');
          }

          if (invitation.expiresAt.getTime() <= now.getTime()) {
            throw new ConflictException('La invitación ya expiró');
          }

          invitation.revokedAt = now;
          const saved = await invRepo.save(invitation);

          await this.auditService.record(
            {
              action: 'invitation.revoked',
              entityType: 'Invitation',
              entityId: saved.id,
              actorUserId: auth.userId,
              organizationId: saved.organizationId,
              metadata: {
                role: saved.role,
                emailHash: this.hashEmail(saved.email),
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );

          return this.toResponseDto(saved, now);
        }),
      { isRetryable: isRetryableUserError },
    );
  }

  private async assertRevokeScopeAndRole(
    auth: AuthContext,
    invitation: Invitation,
    context?: UserRequestContext,
    manager?: EntityManager,
  ): Promise<void> {
    const scope = await this.userScopeService.resolveForInvitations(
      auth,
      invitation.organizationId,
      { requireActive: false, manager },
      context,
    );

    this.userScopeService.assertRoleOperationAllowed(
      scope.actorRole,
      scope.targetOrg,
      invitation.role,
    );
  }

  private async assertInvitableUserAndMembership(
    normalizedEmail: string,
    organizationId: string,
    userRepo: Repository<User>,
    membershipRepo: Repository<Membership>,
  ): Promise<void> {
    const existingUser = await userRepo.findOne({
      where: { email: normalizedEmail },
      withDeleted: true,
    });

    if (!existingUser) {
      return;
    }

    if (existingUser.platformRole !== null) {
      throw new ConflictException(
        'No se puede invitar a una cuenta de administrador de plataforma',
      );
    }

    if (existingUser.deletedAt !== null) {
      throw new ConflictException(
        'No se puede invitar a un usuario dado de baja',
      );
    }

    if (!existingUser.isActive) {
      throw new ConflictException(
        'No se puede invitar a un usuario desactivado',
      );
    }

    const existingMembership = await membershipRepo.findOne({
      where: {
        userId: existingUser.id,
        organizationId,
      },
    });

    if (existingMembership) {
      throw new ConflictException(
        'El usuario ya posee una membership en esta organización',
      );
    }
  }

  private applyStatusFilter(
    qb: ReturnType<Repository<Invitation>['createQueryBuilder']>,
    status: InvitationStatus,
    now: Date,
  ): void {
    switch (status) {
      case 'ACCEPTED':
        qb.andWhere('inv.acceptedAt IS NOT NULL');
        break;
      case 'REVOKED':
        qb.andWhere('inv.acceptedAt IS NULL').andWhere(
          'inv.revokedAt IS NOT NULL',
        );
        break;
      case 'EXPIRED':
        qb.andWhere('inv.acceptedAt IS NULL')
          .andWhere('inv.revokedAt IS NULL')
          .andWhere('inv.expiresAt <= :now', { now });
        break;
      case 'PENDING':
        qb.andWhere('inv.acceptedAt IS NULL')
          .andWhere('inv.revokedAt IS NULL')
          .andWhere('inv.expiresAt > :now', { now });
        break;
    }
  }

  computeStatus(invitation: Invitation, now: Date = new Date()): InvitationStatus {
    if (invitation.acceptedAt !== null) {
      return 'ACCEPTED';
    }
    if (invitation.revokedAt !== null) {
      return 'REVOKED';
    }
    if (invitation.expiresAt.getTime() <= now.getTime()) {
      return 'EXPIRED';
    }
    return 'PENDING';
  }

  toResponseDto(
    invitation: Invitation,
    now: Date = new Date(),
  ): InvitationResponseDto {
    return {
      id: invitation.id,
      email: invitation.email,
      organizationId: invitation.organizationId,
      role: invitation.role,
      invitedById: invitation.invitedById,
      expiresAt: invitation.expiresAt.toISOString(),
      acceptedAt: invitation.acceptedAt
        ? invitation.acceptedAt.toISOString()
        : null,
      revokedAt: invitation.revokedAt
        ? invitation.revokedAt.toISOString()
        : null,
      status: this.computeStatus(invitation, now),
      createdAt: invitation.createdAt.toISOString(),
    };
  }

  hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken, 'utf8').digest('hex');
  }

  hashEmail(normalizedEmail: string): string {
    return createHash('sha256').update(normalizedEmail, 'utf8').digest('hex');
  }

  private getInvitationTtlHours(): number {
    const raw = this.configService.get<string>('INVITATION_TTL_HOURS');
    if (!raw) {
      return DEFAULT_INVITATION_TTL_HOURS;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return DEFAULT_INVITATION_TTL_HOURS;
    }
    return parsed;
  }

  protected getManager(manager?: EntityManager): EntityManager {
    return manager ?? this.dataSource.manager;
  }
}
