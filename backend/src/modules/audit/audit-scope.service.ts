import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import type { AuditLog } from '../../database/entities/audit-log.entity.js';
import { OrganizationType, Role } from '../../database/entities/enums.js';
import { Organization } from '../../database/entities/organization.entity.js';
import {
  ACCESS_DENIED_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from './audit.constants.js';
import { AuditService } from './audit.service.js';

export type AuditRequestContext = {
  ipAddress?: string | null;
  userAgent?: string | null;
  method?: string;
};

export type AuditAuthorizedRole = Role.MSP_ADMIN | Role.CLIENT_ADMIN;

export type ResolvedAuditDetailScope = {
  isMspSession: boolean;
  mspId: string;
  orgId: string;
  actorRole: AuditAuthorizedRole;
};

export type ResolvedAuditListScope =
  | {
      kind: 'msp_aggregated';
      mspId: string;
      actorRole: Role.MSP_ADMIN;
    }
  | {
      kind: 'single_organization';
      mspId: string;
      organizationId: string;
      actorRole: AuditAuthorizedRole;
    };

export type InitialAuditListScopeResolution =
  | {
      kind: 'ready';
      resolved: ResolvedAuditListScope;
    }
  | {
      kind: 'requires_msp_org_lookup';
      mspId: string;
      actorRole: Role.MSP_ADMIN;
      requestedOrganizationId: string;
    };

export type MspAuditOrganizationLookupResult =
  | {
      status: 'resolved';
      resolved: ResolvedAuditListScope;
    }
  | {
      status: 'not_found';
    }
  | {
      status: 'cross_tenant_denied';
      attemptedOrganizationId: string;
    };

/**
 * Verifica si una organización pertenece al ámbito del MSP indicado
 * (su propia organización MSP o una CLIENT vinculada a ese MSP),
 * sin filtrar por `status` ni por `deletedAt`.
 */
export function isOrganizationInMspScope(
  mspId: string,
  organization: Pick<Organization, 'id' | 'type' | 'mspId'>,
): boolean {
  return (
    organization.id === mspId ||
    (organization.type === OrganizationType.CLIENT &&
      organization.mspId === mspId)
  );
}

@Injectable()
export class AuditScopeService {
  private readonly logger = new Logger(AuditScopeService.name);

  constructor(private readonly auditService: AuditService) {}

  /**
   * Valida síncronamente que el contexto autenticado corresponda a `MSP_ADMIN`
   * o `CLIENT_ADMIN` en un tenant válido. Rechaza con `403 Forbidden` a
   * `PLATFORM_ADMIN`, `MSP_TECHNICIAN`, `CLIENT_USER` y contextos incompletos.
   */
  assertAuditAccessContext(auth: AuthContext): ResolvedAuditDetailScope {
    if (auth.platformRole === Role.PLATFORM_ADMIN) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    if (!auth.orgId || !auth.mspId || !auth.role) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    if (auth.role !== Role.MSP_ADMIN && auth.role !== Role.CLIENT_ADMIN) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    const isMspSession = auth.orgId === auth.mspId;
    if (isMspSession && auth.role !== Role.MSP_ADMIN) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    return {
      isMspSession,
      mspId: auth.mspId,
      orgId: auth.orgId,
      actorRole: auth.role,
    };
  }

  /**
   * Ejecuta las validaciones previas fuera de la transacción `READ ONLY` para
   * `GET /api/audit-logs`:
   * - En sesión `MSP` sin `?organizationId`: habilita consulta agregada (propia MSP + sus CLIENT).
   * - En sesión `MSP` con `?organizationId`: difiere la validación al snapshot `REPEATABLE READ`.
   * - En sesión `CLIENT`: acota estrictamente a `auth.orgId`; si `?organizationId` difiere,
   *   registra `auth.cross_tenant_denied` fuera de transacción y lanza `404`.
   */
  async resolveInitialListScope(
    auth: AuthContext,
    requestedOrganizationId: string | undefined,
    context?: AuditRequestContext,
  ): Promise<InitialAuditListScopeResolution> {
    const detailScope = this.assertAuditAccessContext(auth);

    if (detailScope.isMspSession) {
      if (!requestedOrganizationId) {
        return {
          kind: 'ready',
          resolved: {
            kind: 'msp_aggregated',
            mspId: detailScope.mspId,
            actorRole: Role.MSP_ADMIN,
          },
        };
      }

      return {
        kind: 'requires_msp_org_lookup',
        mspId: detailScope.mspId,
        actorRole: Role.MSP_ADMIN,
        requestedOrganizationId,
      };
    }

    if (
      requestedOrganizationId !== undefined &&
      requestedOrganizationId !== detailScope.orgId
    ) {
      await this.recordCrossTenantDenied(
        auth,
        'Organization',
        requestedOrganizationId,
        context,
      );
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    return {
      kind: 'ready',
      resolved: {
        kind: 'single_organization',
        mspId: detailScope.mspId,
        organizationId: detailScope.orgId,
        actorRole: detailScope.actorRole,
      },
    };
  }

  /**
   * Resuelve una organización solicitada por `?organizationId` en sesión `MSP`
   * dentro de la transacción `REPEATABLE READ READ ONLY`, incluyendo organizaciones
   * `SUSPENDED` y dadas de baja lógica (`withDeleted: true`).
   */
  async resolveMspOrganizationInTransaction(
    auth: AuthContext,
    requestedOrganizationId: string,
    manager: EntityManager,
  ): Promise<MspAuditOrganizationLookupResult> {
    const detailScope = this.assertAuditAccessContext(auth);

    if (!detailScope.isMspSession || detailScope.actorRole !== Role.MSP_ADMIN) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    const organization = await manager.getRepository(Organization).findOne({
      where: { id: requestedOrganizationId },
      withDeleted: true,
    });

    if (!organization) {
      return { status: 'not_found' };
    }

    if (!this.isOrganizationInMspScope(detailScope.mspId, organization)) {
      return {
        status: 'cross_tenant_denied',
        attemptedOrganizationId: requestedOrganizationId,
      };
    }

    return {
      status: 'resolved',
      resolved: {
        kind: 'single_organization',
        mspId: detailScope.mspId,
        organizationId: organization.id,
        actorRole: Role.MSP_ADMIN,
      },
    };
  }

  isOrganizationInMspScope(
    mspId: string,
    organization: Pick<Organization, 'id' | 'type' | 'mspId'>,
  ): boolean {
    return isOrganizationInMspScope(mspId, organization);
  }

  /**
   * Evalúa si un registro `AuditLog` (con su `organization` cargada con `withDeleted`)
   * pertenece al ámbito autorizado del actor. Eventos con `organizationId === null`
   * quedan siempre fuera de ámbito.
   */
  isAuditLogInScope(
    scope: ResolvedAuditDetailScope,
    auditLog: Pick<AuditLog, 'organizationId' | 'organization'>,
  ): boolean {
    if (!auditLog.organizationId) {
      return false;
    }

    if (!scope.isMspSession) {
      return auditLog.organizationId === scope.orgId;
    }

    if (!auditLog.organization) {
      return false;
    }

    return this.isOrganizationInMspScope(scope.mspId, auditLog.organization);
  }

  /**
   * Registra un intento de acceso cross-tenant (`auth.cross_tenant_denied`)
   * siempre fuera de la transacción `READ ONLY`, sin interrumpir el `404` ante
   * fallos eventuales de auditoría.
   */
  async recordCrossTenantDenied(
    auth: AuthContext,
    entityType: 'Organization' | 'AuditLog',
    entityId: string,
    context?: AuditRequestContext,
  ): Promise<void> {
    try {
      await this.auditService.record({
        action: 'auth.cross_tenant_denied',
        entityType,
        entityId,
        actorUserId: auth.userId,
        organizationId: auth.orgId ?? null,
        metadata: {
          ...(entityType === 'Organization'
            ? { attemptedOrganizationId: entityId }
            : { attemptedAuditLogId: entityId }),
          method: context?.method?.toUpperCase() ?? 'GET',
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
}
