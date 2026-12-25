import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource, EntityManager, Repository } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import { acquireAdvisoryLocks } from '../../common/utils/advisory-lock.util.js';
import { runWithTransactionRetry } from '../../common/utils/transaction-retry.util.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Invitation } from '../../database/entities/invitation.entity.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditService } from '../audit/audit.service.js';
import {
  PASSWORD_MAX_BYTES,
  PasswordPolicyService,
} from '../auth/password-policy.service.js';
import { AcceptInvitationDto } from './dto/accept-invitation.dto.js';
import { CreateInvitationDto } from './dto/create-invitation.dto.js';
import {
  CreateInvitationResponseDto,
  InvitationListResponseDto,
  InvitationPreviewResponseDto,
  InvitationResponseDto,
} from './dto/invitation-response.dto.js';
import { ListInvitationsQueryDto } from './dto/list-invitations-query.dto.js';
import { PreviewInvitationDto } from './dto/preview-invitation.dto.js';
import { UserMemberResponseDto } from './dto/user-response.dto.js';
import { UserRequestContext, UserScopeService } from './user-scope.service.js';
import {
  ACCESS_DENIED_MESSAGE,
  DEFAULT_INVITATION_TTL_HOURS,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  INVALID_CREDENTIALS_MESSAGE,
  INVALID_OR_EXPIRED_INVITATION_MESSAGE,
  INVITATION_NOT_FOUND_MESSAGE,
  INVITATION_TOKEN_BYTES,
  type InvitationStatus,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  ORGANIZATION_SUSPENDED_MESSAGE,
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
    private readonly passwordPolicyService: PasswordPolicyService,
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

    if (
      !preloaded ||
      !preloaded.organization ||
      preloaded.organization.deletedAt !== null
    ) {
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

  async preview(
    dto: PreviewInvitationDto,
  ): Promise<InvitationPreviewResponseDto> {
    const tokenHash = this.hashToken(dto.token);
    const now = new Date();

    const invitation = await this.loadInvitationForPublicAction(
      tokenHash,
      now,
      this.invitationRepository,
    );

    const existingUser = await this.userRepository.findOne({
      where: { email: invitation.email },
      withDeleted: true,
    });

    if (
      existingUser &&
      (existingUser.deletedAt !== null ||
        !existingUser.isActive ||
        existingUser.platformRole !== null)
    ) {
      throw new NotFoundException(INVALID_OR_EXPIRED_INVITATION_MESSAGE);
    }

    return {
      email: invitation.email,
      organizationId: invitation.organizationId,
      organizationName: invitation.organization.name,
      organizationType: invitation.organization.type,
      role: invitation.role,
      expiresAt: invitation.expiresAt.toISOString(),
      existingUser: Boolean(existingUser),
    };
  }

  async accept(
    dto: AcceptInvitationDto,
    context?: UserRequestContext,
  ): Promise<UserMemberResponseDto> {
    const tokenHash = this.hashToken(dto.token);
    const preNow = new Date();

    const preInvitation = await this.loadInvitationForPublicAction(
      tokenHash,
      preNow,
      this.invitationRepository,
    );

    const preUser = await this.userRepository
      .createQueryBuilder('u')
      .withDeleted()
      .addSelect('u.passwordHash')
      .where('u.email = :email', { email: preInvitation.email })
      .getOne();

    let preSnapshot: {
      id: string;
      passwordHash: string;
      sessionVersion: number;
    } | null = null;
    let newPasswordHash: string | null = null;
    let newFullName: string | null = null;

    if (preUser) {
      if (
        preUser.deletedAt !== null ||
        !preUser.isActive ||
        preUser.platformRole !== null
      ) {
        throw new NotFoundException(INVALID_OR_EXPIRED_INVITATION_MESSAGE);
      }

      if (Buffer.byteLength(dto.password, 'utf8') > PASSWORD_MAX_BYTES) {
        throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
      }

      const passwordMatches = await bcrypt.compare(
        dto.password,
        preUser.passwordHash,
      );
      if (!passwordMatches) {
        throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
      }

      preSnapshot = {
        id: preUser.id,
        passwordHash: preUser.passwordHash,
        sessionVersion: preUser.sessionVersion,
      };
    } else {
      const trimmedName = dto.fullName?.trim();
      if (!trimmedName) {
        throw new BadRequestException(
          'El nombre completo es obligatorio para crear la cuenta',
        );
      }
      newFullName = trimmedName;
      this.passwordPolicyService.assertValid(dto.password, {
        email: preInvitation.email,
        fullName: trimmedName,
      });
      newPasswordHash = await bcrypt.hash(dto.password, 12);
    }

    return runWithTransactionRetry(
      () =>
        this.dataSource.transaction(async (manager) => {
          const lockKeys = [
            `invitation:${tokenHash}`,
            `email:${preInvitation.email}`,
            `org:${preInvitation.organizationId}`,
          ];
          if (
            preInvitation.organization.type === OrganizationType.CLIENT &&
            preInvitation.organization.mspId
          ) {
            lockKeys.push(`org:${preInvitation.organization.mspId}`);
          }
          if (preSnapshot) {
            lockKeys.push(`user:${preSnapshot.id}`);
          }

          await acquireAdvisoryLocks(manager, lockKeys);

          const now = new Date();
          const invRepo = manager.getRepository(Invitation);
          const invitation = await this.loadInvitationForPublicAction(
            tokenHash,
            now,
            invRepo,
          );

          const userRepo = manager.getRepository(User);
          const membershipRepo = manager.getRepository(Membership);

          const currentUser = await userRepo
            .createQueryBuilder('u')
            .withDeleted()
            .addSelect('u.passwordHash')
            .where('u.email = :email', { email: invitation.email })
            .getOne();

          let targetUser: User;

          if (preSnapshot === null) {
            if (currentUser) {
              throw new ConflictException(
                'El usuario ya fue registrado concurrentemente',
              );
            }

            try {
              const createdUser = userRepo.create({
                email: invitation.email,
                fullName: newFullName ?? '',
                passwordHash: newPasswordHash ?? '',
                isActive: true,
                sessionVersion: 0,
                platformRole: null,
              });
              targetUser = await userRepo.save(createdUser);
            } catch (error) {
              if (this.isUniqueViolation(error)) {
                throw new ConflictException(
                  'El correo electrónico ya se encuentra registrado',
                );
              }
              throw error;
            }
          } else {
            if (
              !currentUser ||
              currentUser.deletedAt !== null ||
              !currentUser.isActive ||
              currentUser.platformRole !== null
            ) {
              throw new ConflictException(
                'El estado del usuario cambió durante la aceptación',
              );
            }

            if (
              currentUser.passwordHash !== preSnapshot.passwordHash ||
              currentUser.sessionVersion !== preSnapshot.sessionVersion
            ) {
              throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
            }

            const existingMembership = await membershipRepo.findOne({
              where: {
                userId: currentUser.id,
                organizationId: invitation.organizationId,
              },
            });
            if (existingMembership) {
              throw new ConflictException(
                'El usuario ya posee una membership en esta organización',
              );
            }

            targetUser = currentUser;
          }

          let savedMembership: Membership;
          try {
            const membership = membershipRepo.create({
              userId: targetUser.id,
              organizationId: invitation.organizationId,
              role: invitation.role,
              isActive: true,
            });
            savedMembership = await membershipRepo.save(membership);
          } catch (error) {
            if (this.isUniqueViolation(error)) {
              throw new ConflictException(
                'El usuario ya posee una membership en esta organización',
              );
            }
            throw error;
          }

          invitation.acceptedAt = now;
          await invRepo.save(invitation);

          await this.auditService.record(
            {
              action: 'invitation.accepted',
              entityType: 'Invitation',
              entityId: invitation.id,
              actorUserId: targetUser.id,
              organizationId: invitation.organizationId,
              metadata: {
                role: invitation.role,
                existingUser: preSnapshot !== null,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );

          await this.auditService.record(
            {
              action: 'membership.created',
              entityType: 'Membership',
              entityId: savedMembership.id,
              actorUserId: targetUser.id,
              organizationId: invitation.organizationId,
              metadata: {
                targetUserId: targetUser.id,
                role: savedMembership.role,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );

          return {
            id: targetUser.id,
            email: targetUser.email,
            fullName: targetUser.fullName,
            userIsActive: targetUser.isActive,
            membership: {
              id: savedMembership.id,
              organizationId: savedMembership.organizationId,
              role: savedMembership.role,
              isActive: savedMembership.isActive,
              createdAt: savedMembership.createdAt.toISOString(),
              updatedAt: savedMembership.updatedAt.toISOString(),
            },
            createdAt: targetUser.createdAt.toISOString(),
            updatedAt: targetUser.updatedAt.toISOString(),
          };
        }),
      { isRetryable: isRetryableUserError },
    );
  }

  private async loadInvitationForPublicAction(
    tokenHash: string,
    now: Date,
    repo: Repository<Invitation>,
  ): Promise<Invitation> {
    const invitation = await repo
      .createQueryBuilder('inv')
      .leftJoinAndSelect('inv.organization', 'org')
      .leftJoinAndSelect('org.msp', 'msp')
      .where('inv.tokenHash = :tokenHash', { tokenHash })
      .getOne();

    if (
      !invitation ||
      invitation.revokedAt !== null ||
      invitation.acceptedAt !== null ||
      invitation.expiresAt.getTime() <= now.getTime()
    ) {
      throw new NotFoundException(INVALID_OR_EXPIRED_INVITATION_MESSAGE);
    }

    const org = invitation.organization;
    if (
      !org ||
      org.deletedAt !== null ||
      org.status !== OrganizationStatus.ACTIVE
    ) {
      throw new NotFoundException(INVALID_OR_EXPIRED_INVITATION_MESSAGE);
    }

    if (org.type === OrganizationType.CLIENT) {
      const msp = org.msp;
      if (
        !msp ||
        msp.deletedAt !== null ||
        msp.status !== OrganizationStatus.ACTIVE
      ) {
        throw new NotFoundException(INVALID_OR_EXPIRED_INVITATION_MESSAGE);
      }
    }

    const isMspRole =
      invitation.role === Role.MSP_ADMIN ||
      invitation.role === Role.MSP_TECHNICIAN;
    const isClientRole =
      invitation.role === Role.CLIENT_ADMIN ||
      invitation.role === Role.CLIENT_USER;

    if (
      (org.type === OrganizationType.MSP && !isMspRole) ||
      (org.type === OrganizationType.CLIENT && !isClientRole)
    ) {
      throw new NotFoundException(INVALID_OR_EXPIRED_INVITATION_MESSAGE);
    }

    return invitation;
  }

  private isUniqueViolation(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
      return false;
    }
    const record = error as Record<string, unknown>;
    const directCode =
      typeof record.code === 'string' ? record.code : undefined;
    let driverCode: string | undefined;
    if (record.driverError && typeof record.driverError === 'object') {
      const driverRecord = record.driverError as Record<string, unknown>;
      if (typeof driverRecord.code === 'string') {
        driverCode = driverRecord.code;
      }
    }
    return (directCode ?? driverCode) === '23505';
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

  computeStatus(
    invitation: Invitation,
    now: Date = new Date(),
  ): InvitationStatus {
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
