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
  ORGANIZATION_ID_REQUIRED_FOR_MSP_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  ORGANIZATION_SUSPENDED_MESSAGE,
} from './inventory.constants.js';

export type InventoryRequestContext = {
  ipAddress?: string | null;
  userAgent?: string | null;
  method?: string;
};

/**
 * Resultado de la resolución de ámbito para operaciones de inventario.
 */
export type ResolvedInventoryScope = {
  /** Rol efectivo del actor en la sesión actual. */
  actorRole: Role;
  /** Organización CLIENT objetivo (para POST, GET :id, PATCH, DELETE). */
  targetOrg: Organization;
};

/**
 * Resultado de la resolución de ámbito para listado agregado en sesión MSP.
 */
export type ResolvedInventoryListScope = {
  actorRole: Role;
  /** IDs de CLIENTs del MSP (todas o filtrada a una). */
  clientOrgIds: string[];
  /** Organización CLIENT específica si se filtró por organizationId. */
  targetOrg?: Organization;
};

@Injectable()
export class InventoryScopeService {
  private readonly logger = new Logger(InventoryScopeService.name);

  constructor(
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Resuelve el ámbito para operaciones de mutación (POST) y detalle/mutación (GET :id, PATCH, DELETE).
   * - PLATFORM_ADMIN → 403
   * - Sesión MSP: organizationId obligatorio en POST, valida CLIENT de su MSP.
   * - Sesión CLIENT: organizationId opcional, debe coincidir con auth.orgId.
   *
   * @param requireActive Si true, rechaza CLIENT SUSPENDED con 409.
   */
  async resolveForMutation(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { requireActive: boolean; manager?: EntityManager },
    context?: InventoryRequestContext,
  ): Promise<ResolvedInventoryScope> {
    this.assertNotPlatformAdmin(auth);

    if (!auth.orgId || !auth.role || !auth.mspId) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    const isMspSession = auth.orgId === auth.mspId;

    if (isMspSession) {
      return this.resolveForMspMutation(auth, requestedOrgId, options, context);
    }

    return this.resolveForClientSession(auth, requestedOrgId, options, context);
  }

  /**
   * Resuelve el ámbito para listado (GET /api/assets).
   * - PLATFORM_ADMIN → 403
   * - Sesión MSP sin organizationId: agrega todas las CLIENT del MSP.
   * - Sesión MSP con organizationId: filtra a esa CLIENT validada.
   * - Sesión CLIENT: solo auth.orgId.
   */
  async resolveForList(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { manager?: EntityManager },
    context?: InventoryRequestContext,
  ): Promise<ResolvedInventoryListScope> {
    this.assertNotPlatformAdmin(auth);

    if (!auth.orgId || !auth.role || !auth.mspId) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    const isMspSession = auth.orgId === auth.mspId;

    if (isMspSession) {
      return this.resolveForMspList(auth, requestedOrgId, options, context);
    }

    return this.resolveForClientList(auth, requestedOrgId, context);
  }

  /**
   * Registra un intento de acceso cross-tenant fuera de transacción.
   */
  async recordCrossTenantDenied(
    auth: AuthContext,
    entityType: 'Organization' | 'Asset',
    entityId: string,
    context?: InventoryRequestContext,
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

  // ─── Helpers privados ────────────────────────────────────────────────

  private assertNotPlatformAdmin(auth: AuthContext): void {
    if (auth.platformRole === Role.PLATFORM_ADMIN) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }
  }

  /**
   * Sesión MSP, mutación (POST, o validación de CLIENT para PATCH/DELETE).
   * organizationId obligatorio.
   */
  private async resolveForMspMutation(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { requireActive: boolean; manager?: EntityManager },
    context?: InventoryRequestContext,
  ): Promise<ResolvedInventoryScope> {
    if (!requestedOrgId) {
      throw new BadRequestException(ORGANIZATION_ID_REQUIRED_FOR_MSP_MESSAGE);
    }

    const org = await this.findOrganization(requestedOrgId, options.manager);

    if (
      !org ||
      org.type !== OrganizationType.CLIENT ||
      org.mspId !== auth.mspId
    ) {
      if (
        org &&
        (org.type !== OrganizationType.CLIENT || org.mspId !== auth.mspId)
      ) {
        await this.recordCrossTenantDenied(
          auth,
          'Organization',
          requestedOrgId,
          context,
        );
      }
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    if (options.requireActive && org.status !== OrganizationStatus.ACTIVE) {
      throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
    }

    return {
      actorRole: auth.role!,
      targetOrg: org,
    };
  }

  /**
   * Sesión MSP, listado.
   * Sin organizationId: agrega todas las CLIENT del MSP.
   * Con organizationId: filtra a esa CLIENT validada.
   */
  private async resolveForMspList(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { manager?: EntityManager },
    context?: InventoryRequestContext,
  ): Promise<ResolvedInventoryListScope> {
    if (!requestedOrgId) {
      const repo = options.manager
        ? options.manager.getRepository(Organization)
        : this.organizationRepository;

      const clientOrgs = await repo.find({
        where: {
          mspId: auth.mspId!,
          type: OrganizationType.CLIENT,
        },
        withDeleted: false,
        select: { id: true },
      });

      return {
        actorRole: auth.role!,
        clientOrgIds: clientOrgs.map((org) => org.id),
      };
    }

    const org = await this.findOrganization(requestedOrgId, options.manager);

    if (
      !org ||
      org.type !== OrganizationType.CLIENT ||
      org.mspId !== auth.mspId
    ) {
      if (
        org &&
        (org.type !== OrganizationType.CLIENT || org.mspId !== auth.mspId)
      ) {
        await this.recordCrossTenantDenied(
          auth,
          'Organization',
          requestedOrgId,
          context,
        );
      }
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    return {
      actorRole: auth.role!,
      clientOrgIds: [org.id],
      targetOrg: org,
    };
  }

  /**
   * Sesión CLIENT: organizationId opcional, debe coincidir con auth.orgId.
   */
  private async resolveForClientSession(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { requireActive: boolean; manager?: EntityManager },
    context?: InventoryRequestContext,
  ): Promise<ResolvedInventoryScope> {
    if (requestedOrgId && requestedOrgId !== auth.orgId) {
      await this.recordCrossTenantDenied(
        auth,
        'Organization',
        requestedOrgId,
        context,
      );
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    const org = await this.findOrganization(auth.orgId!, options.manager);

    if (!org || org.type !== OrganizationType.CLIENT) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    if (options.requireActive && org.status !== OrganizationStatus.ACTIVE) {
      throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
    }

    return {
      actorRole: auth.role!,
      targetOrg: org,
    };
  }

  /**
   * Sesión CLIENT, listado.
   */
  private async resolveForClientList(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    context?: InventoryRequestContext,
  ): Promise<ResolvedInventoryListScope> {
    if (requestedOrgId && requestedOrgId !== auth.orgId) {
      await this.recordCrossTenantDenied(
        auth,
        'Organization',
        requestedOrgId,
        context,
      );
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    return {
      actorRole: auth.role!,
      clientOrgIds: [auth.orgId!],
    };
  }

  /**
   * Busca una organización no eliminada por ID.
   */
  private async findOrganization(
    id: string,
    manager?: EntityManager,
  ): Promise<Organization | null> {
    const repo = manager
      ? manager.getRepository(Organization)
      : this.organizationRepository;

    return repo.findOne({
      where: { id },
      withDeleted: false,
    });
  }
}
