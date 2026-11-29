import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import { OrganizationType, Role } from '../../database/entities/enums.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { AuditService } from '../audit/audit.service.js';
import type { DashboardScope } from './dashboard-rules.js';
import {
  ACCESS_DENIED_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from './dashboard.constants.js';

export type DashboardRequestContext = {
  ipAddress?: string | null;
  userAgent?: string | null;
  method?: string;
};

export type ResolvedDashboardScope = {
  scope: DashboardScope;
  mspId: string;
  organizationId: string | null;
  actorRole: Role;
  requesterUserId: string | null;
};

export type InitialDashboardScopeResolution =
  | {
      kind: 'ready';
      resolved: ResolvedDashboardScope;
    }
  | {
      kind: 'requires_msp_org_lookup';
      requestedOrganizationId: string;
    };

export type MspOrganizationLookupResult =
  | {
      status: 'resolved';
      resolved: ResolvedDashboardScope;
    }
  | {
      status: 'not_found';
    }
  | {
      status: 'cross_tenant_denied';
      attemptedOrganizationId: string;
    };

const ALLOWED_DASHBOARD_ROLES = new Set<Role>([
  Role.MSP_ADMIN,
  Role.MSP_TECHNICIAN,
  Role.CLIENT_ADMIN,
  Role.CLIENT_USER,
]);

const MSP_STAFF_ROLES = new Set<Role>([
  Role.MSP_ADMIN,
  Role.MSP_TECHNICIAN,
]);

@Injectable()
export class DashboardScopeService {
  private readonly logger = new Logger(DashboardScopeService.name);

  constructor(private readonly auditService: AuditService) {}

  /**
   * Ejecuta las validaciones síncronas/inmediatas previas a la transacción READ ONLY:
   * - Rechaza PLATFORM_ADMIN o contextos inválidos con 403 Forbidden.
   * - En sesión CLIENT, rechaza cualquier organizationId distinto de auth.orgId
   *   registrando auth.cross_tenant_denied fuera de transacción y lanzando 404.
   * - En sesión MSP sin organizationId, resuelve scope = 'MSP'.
   * - En sesión MSP con organizationId, delega la validación al snapshot transaccional.
   */
  async resolveInitialScope(
    auth: AuthContext,
    requestedOrganizationId: string | undefined,
    context?: DashboardRequestContext,
  ): Promise<InitialDashboardScopeResolution> {
    this.assertAuthenticatedOperationalContext(auth);

    const isMspSession = auth.orgId === auth.mspId;

    if (isMspSession) {
      if (!MSP_STAFF_ROLES.has(auth.role!)) {
        throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
      }

      if (!requestedOrganizationId) {
        return {
          kind: 'ready',
          resolved: {
            scope: 'MSP',
            mspId: auth.mspId!,
            organizationId: null,
            actorRole: auth.role!,
            requesterUserId: null,
          },
        };
      }

      return {
        kind: 'requires_msp_org_lookup',
        requestedOrganizationId,
      };
    }

    if (
      requestedOrganizationId !== undefined &&
      requestedOrganizationId !== auth.orgId
    ) {
      await this.recordCrossTenantDenied(
        auth,
        requestedOrganizationId,
        context,
      );
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    return {
      kind: 'ready',
      resolved: {
        scope: 'CLIENT',
        mspId: auth.mspId!,
        organizationId: auth.orgId!,
        actorRole: auth.role!,
        requesterUserId:
          auth.role === Role.CLIENT_USER ? auth.userId : null,
      },
    };
  }

  /**
   * Valida una organización CLIENT solicitada por una sesión MSP dentro del
   * mismo snapshot REPEATABLE READ READ ONLY, sin realizar escrituras ni auditoría.
   */
  async resolveMspOrganizationInTransaction(
    auth: AuthContext,
    requestedOrganizationId: string,
    manager: EntityManager,
  ): Promise<MspOrganizationLookupResult> {
    this.assertAuthenticatedOperationalContext(auth);

    if (auth.orgId !== auth.mspId || !MSP_STAFF_ROLES.has(auth.role!)) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    const organizationRepository = manager.getRepository(Organization);
    const organization = await organizationRepository.findOne({
      where: { id: requestedOrganizationId },
      withDeleted: false,
    });

    if (!organization) {
      return { status: 'not_found' };
    }

    if (
      organization.type !== OrganizationType.CLIENT ||
      organization.mspId !== auth.mspId
    ) {
      return {
        status: 'cross_tenant_denied',
        attemptedOrganizationId: requestedOrganizationId,
      };
    }

    return {
      status: 'resolved',
      resolved: {
        scope: 'CLIENT',
        mspId: auth.mspId!,
        organizationId: organization.id,
        actorRole: auth.role!,
        requesterUserId: null,
      },
    };
  }

  /**
   * Registra un intento de acceso cross-tenant siempre fuera de la transacción READ ONLY.
   */
  async recordCrossTenantDenied(
    auth: AuthContext,
    attemptedOrganizationId: string,
    context?: DashboardRequestContext,
  ): Promise<void> {
    try {
      await this.auditService.record({
        action: 'auth.cross_tenant_denied',
        entityType: 'Organization',
        entityId: attemptedOrganizationId,
        actorUserId: auth.userId,
        organizationId: auth.orgId ?? null,
        metadata: {
          attemptedOrganizationId,
          method: context?.method?.toUpperCase() ?? 'GET',
        },
        ipAddress: context?.ipAddress ?? null,
        userAgent: context?.userAgent ?? null,
      });
    } catch (auditError) {
      this.logger.error(
        `Error registrando auditoría cross-tenant para Organization ${attemptedOrganizationId}`,
        auditError,
      );
    }
  }

  private assertAuthenticatedOperationalContext(auth: AuthContext): void {
    if (auth.platformRole === Role.PLATFORM_ADMIN) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    if (!auth.orgId || !auth.mspId || !auth.role) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    if (!ALLOWED_DASHBOARD_ROLES.has(auth.role)) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }
  }
}
