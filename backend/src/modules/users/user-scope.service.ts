import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { AuditService } from '../audit/audit.service.js';
import {
  ACCESS_DENIED_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  ORGANIZATION_SUSPENDED_MESSAGE,
} from './users.constants.js';

export type UserRequestContext = {
  ipAddress?: string | null;
  userAgent?: string | null;
  method?: string;
};

export type ResolvedActorScope = {
  actorRole: Role;
  targetOrg: Organization;
};

@Injectable()
export class UserScopeService {
  private readonly logger = new Logger(UserScopeService.name);

  constructor(
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Resuelve la organización objetivo y valida el ámbito del actor para
   * operaciones sobre `/api/invitations`.
   * Soporta `PLATFORM_ADMIN` (solo bootstrap de `MSP`), `MSP_ADMIN` (su `MSP`
   * y sus `CLIENT`) y `CLIENT_ADMIN` (solo su `CLIENT`).
   */
  async resolveForInvitations(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { requireActive: boolean; manager?: EntityManager },
    context?: UserRequestContext,
  ): Promise<ResolvedActorScope> {
    if (auth.platformRole === Role.PLATFORM_ADMIN) {
      if (!requestedOrgId) {
        throw new BadRequestException(
          'organizationId es obligatorio para PLATFORM_ADMIN',
        );
      }

      const org = await this.findActiveScopeOrganization(
        requestedOrgId,
        options.manager,
      );
      if (!org) {
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      if (org.type !== OrganizationType.MSP) {
        await this.recordCrossTenantDenied(
          auth,
          'Organization',
          requestedOrgId,
          context,
        );
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      if (options.requireActive && org.status !== OrganizationStatus.ACTIVE) {
        throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
      }

      return {
        actorRole: Role.PLATFORM_ADMIN,
        targetOrg: org,
      };
    }

    return this.resolveTenantActorScope(auth, requestedOrgId, options, context);
  }

  /**
   * Resuelve la organización objetivo y valida el ámbito del actor para
   * operaciones de gestión en `/api/users`.
   * Prohíbe explícitamente a `PLATFORM_ADMIN` (`403`).
   */
  async resolveForUsers(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { requireActive: boolean; manager?: EntityManager },
    context?: UserRequestContext,
  ): Promise<ResolvedActorScope> {
    if (auth.platformRole === Role.PLATFORM_ADMIN) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    return this.resolveTenantActorScope(auth, requestedOrgId, options, context);
  }

  /**
   * Valida que el actor pueda operar sobre un rol específico dentro de la
   * organización objetivo (invitaciones o cambios de membership).
   */
  assertRoleOperationAllowed(
    actorRole: Role,
    targetOrg: Organization,
    targetRole: Role,
  ): void {
    if (actorRole === Role.PLATFORM_ADMIN) {
      if (targetRole !== Role.MSP_ADMIN) {
        throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
      }
      if (targetOrg.type !== OrganizationType.MSP) {
        throw new BadRequestException(
          'El rol MSP_ADMIN solo aplica a organizaciones MSP',
        );
      }
      return;
    }

    if (actorRole === Role.CLIENT_ADMIN) {
      if (targetRole !== Role.CLIENT_USER) {
        throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
      }
      return;
    }

    if (actorRole === Role.MSP_ADMIN) {
      this.assertRoleMatchesOrganizationType(targetOrg.type, targetRole);
      return;
    }

    throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
  }

  assertRoleMatchesOrganizationType(
    orgType: OrganizationType,
    role: Role,
  ): void {
    const isMspRole =
      role === Role.MSP_ADMIN || role === Role.MSP_TECHNICIAN;
    const isClientRole =
      role === Role.CLIENT_ADMIN || role === Role.CLIENT_USER;

    if (orgType === OrganizationType.MSP && !isMspRole) {
      throw new BadRequestException(
        'Solo se permiten roles MSP_ADMIN o MSP_TECHNICIAN en una organización MSP',
      );
    }

    if (orgType === OrganizationType.CLIENT && !isClientRole) {
      throw new BadRequestException(
        'Solo se permiten roles CLIENT_ADMIN o CLIENT_USER en una organización CLIENT',
      );
    }
  }

  /**
   * Verifica si una organización pertenece al ámbito de un `MSP_ADMIN` o `CLIENT_ADMIN`.
   */
  isOrganizationInActorScope(
    actorRole: Role,
    actorOrgId: string,
    org: Organization,
  ): boolean {
    if (actorRole === Role.PLATFORM_ADMIN) {
      return org.type === OrganizationType.MSP;
    }
    if (actorRole === Role.CLIENT_ADMIN) {
      return org.id === actorOrgId;
    }
    if (actorRole === Role.MSP_ADMIN) {
      return (
        org.id === actorOrgId ||
        (org.type === OrganizationType.CLIENT && org.mspId === actorOrgId)
      );
    }
    return false;
  }

  async recordCrossTenantDenied(
    auth: AuthContext,
    entityType: 'Organization' | 'User' | 'Invitation',
    entityId: string,
    context?: UserRequestContext,
  ): Promise<void> {
    try {
      await this.auditService.record({
        action: 'auth.cross_tenant_denied',
        entityType,
        entityId,
        actorUserId: auth.userId,
        organizationId: auth.orgId ?? null,
        metadata: {
          attemptedOrganizationId: entityId,
          method: context?.method?.toUpperCase() ?? 'UNKNOWN',
        },
        ipAddress: context?.ipAddress ?? null,
        userAgent: context?.userAgent ?? null,
      });
    } catch (auditError) {
      this.logger.error(
        `Error registrando auditoría cross-tenant para ${entityType} ${entityId}`,
        auditError,
      );
    }
  }

  private async resolveTenantActorScope(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { requireActive: boolean; manager?: EntityManager },
    context?: UserRequestContext,
  ): Promise<ResolvedActorScope> {
    if (!auth.orgId || !auth.role) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    if (auth.role === Role.MSP_ADMIN) {
      const sessionOrg = await this.findActiveScopeOrganization(
        auth.orgId,
        options.manager,
      );
      if (
        !sessionOrg ||
        sessionOrg.type !== OrganizationType.MSP ||
        sessionOrg.status !== OrganizationStatus.ACTIVE
      ) {
        throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
      }

      const targetOrg =
        !requestedOrgId || requestedOrgId === auth.orgId
          ? sessionOrg
          : await this.findActiveScopeOrganization(
              requestedOrgId,
              options.manager,
            );

      if (!targetOrg) {
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      if (
        !this.isOrganizationInActorScope(Role.MSP_ADMIN, auth.orgId, targetOrg)
      ) {
        await this.recordCrossTenantDenied(
          auth,
          'Organization',
          targetOrg.id,
          context,
        );
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      if (
        options.requireActive &&
        targetOrg.status !== OrganizationStatus.ACTIVE
      ) {
        throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
      }

      return {
        actorRole: Role.MSP_ADMIN,
        targetOrg,
      };
    }

    if (auth.role === Role.CLIENT_ADMIN) {
      if (requestedOrgId && requestedOrgId !== auth.orgId) {
        await this.recordCrossTenantDenied(
          auth,
          'Organization',
          requestedOrgId,
          context,
        );
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      const targetOrg = await this.findActiveScopeOrganization(
        auth.orgId,
        options.manager,
      );
      if (!targetOrg || targetOrg.type !== OrganizationType.CLIENT) {
        throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
      }

      if (
        options.requireActive &&
        targetOrg.status !== OrganizationStatus.ACTIVE
      ) {
        throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
      }

      return {
        actorRole: Role.CLIENT_ADMIN,
        targetOrg,
      };
    }

    throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
  }

  private async findActiveScopeOrganization(
    organizationId: string,
    manager?: EntityManager,
  ): Promise<Organization | null> {
    const repo = manager
      ? manager.getRepository(Organization)
      : this.organizationRepository;

    return repo.findOne({
      where: { id: organizationId },
      withDeleted: false,
    });
  }
}
