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
import { MaintenanceTask } from '../../database/entities/maintenance-task.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { isClientRole, isMspStaffRole } from './maintenance-rules.js';
import {
  ACCESS_DENIED_MESSAGE,
  MAINTENANCE_TASK_NOT_FOUND_MESSAGE,
  ORGANIZATION_ID_REQUIRED_FOR_MSP_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  ORGANIZATION_SUSPENDED_MESSAGE,
} from './maintenance.constants.js';

export type MaintenanceRequestContext = {
  ipAddress?: string | null;
  userAgent?: string | null;
  method?: string;
};

/**
 * Resultado de la resolución de ámbito organizacional para creación de tareas de mantenimiento.
 */
export type ResolvedMaintenanceScope = {
  actorRole: Role;
  targetOrg: Organization;
};

/**
 * Resultado de la resolución de ámbito para listado de tareas de mantenimiento.
 */
export type ResolvedMaintenanceListScope = {
  actorRole: Role;
  clientOrgIds: string[];
  targetOrg?: Organization;
};

@Injectable()
export class MaintenanceScopeService {
  private readonly logger = new Logger(MaintenanceScopeService.name);

  constructor(
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    @InjectRepository(MaintenanceTask)
    private readonly maintenanceTaskRepository: Repository<MaintenanceTask>,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Resuelve el ámbito organizacional para creación de tareas (POST /api/maintenance).
   * - PLATFORM_ADMIN / CLIENT_ADMIN / CLIENT_USER → 403
   * - Sesión MSP: organizationId obligatorio, valida CLIENT de su MSP.
   * - Sesión CLIENT de MSP_*: organizationId opcional, debe coincidir con auth.orgId.
   */
  async resolveForMutation(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { requireActive: boolean; manager?: EntityManager },
    context?: MaintenanceRequestContext,
  ): Promise<ResolvedMaintenanceScope> {
    this.assertAuthenticatedTenantContext(auth);

    if (!isMspStaffRole(auth.role!)) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    const isMspSession = auth.orgId === auth.mspId;

    if (isMspSession) {
      return this.resolveForMspMutation(
        auth,
        requestedOrgId,
        options,
        context,
      );
    }

    return this.resolveForClientSession(
      auth,
      requestedOrgId,
      options,
      context,
    );
  }

  /**
   * Resuelve el ámbito organizacional para listado (GET /api/maintenance).
   * - PLATFORM_ADMIN → 403
   * - Sesión MSP sin organizationId: agrega todas las CLIENT del MSP (incluidas SUSPENDED).
   * - Sesión MSP con organizationId: filtra a esa CLIENT validada.
   * - Sesión CLIENT: solo auth.orgId.
   */
  async resolveForList(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { manager?: EntityManager },
    context?: MaintenanceRequestContext,
  ): Promise<ResolvedMaintenanceListScope> {
    this.assertAuthenticatedTenantContext(auth);

    const isMspSession = auth.orgId === auth.mspId;

    if (isMspSession) {
      return this.resolveForMspList(auth, requestedOrgId, options, context);
    }

    return this.resolveForClientList(auth, requestedOrgId, context);
  }

  /**
   * Resuelve acceso a una tarea de mantenimiento por ID validando permisos de rol,
   * existencia, ámbito multi-tenant y estado activo de la organización CLIENT (si aplica).
   */
  async resolveTaskAccess(
    auth: AuthContext,
    taskId: string,
    options: {
      requireActiveOrg: boolean;
      requireWrite?: boolean;
      requireDelete?: boolean;
      manager?: EntityManager;
    },
    context?: MaintenanceRequestContext,
  ): Promise<MaintenanceTask> {
    this.assertRoleForTaskOperation(auth, options);

    const repo = options.manager
      ? options.manager.getRepository(MaintenanceTask)
      : this.maintenanceTaskRepository;

    const task = await repo.findOne({
      where: { id: taskId },
      withDeleted: true,
      relations: ['organization'],
    });

    if (!task || task.deletedAt !== null) {
      throw new NotFoundException(MAINTENANCE_TASK_NOT_FOUND_MESSAGE);
    }

    await this.assertTaskScope(auth, task, options, context);
    return task;
  }

  /**
   * Valida permisos de rol, ámbito multi-tenant y estado de la organización CLIENT
   * sobre una instancia ya cargada de MaintenanceTask.
   */
  async assertTaskScope(
    auth: AuthContext,
    task: MaintenanceTask,
    options: {
      requireActiveOrg: boolean;
      requireWrite?: boolean;
      requireDelete?: boolean;
      manager?: EntityManager;
    },
    context?: MaintenanceRequestContext,
  ): Promise<void> {
    this.assertRoleForTaskOperation(auth, options);

    const isMspSession = auth.orgId === auth.mspId;
    const org =
      task.organization ??
      (await this.findOrganization(task.organizationId, options.manager, true));

    if (isMspSession) {
      if (
        task.mspId !== auth.mspId ||
        !org ||
        org.deletedAt !== null ||
        org.type !== OrganizationType.CLIENT ||
        org.mspId !== auth.mspId
      ) {
        await this.recordCrossTenantDenied(
          auth,
          'MaintenanceTask',
          task.id,
          context,
        );
        throw new NotFoundException(MAINTENANCE_TASK_NOT_FOUND_MESSAGE);
      }

      if (
        options.requireActiveOrg &&
        org.status !== OrganizationStatus.ACTIVE
      ) {
        throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
      }
      return;
    }

    if (task.organizationId !== auth.orgId) {
      await this.recordCrossTenantDenied(
        auth,
        'MaintenanceTask',
        task.id,
        context,
      );
      throw new NotFoundException(MAINTENANCE_TASK_NOT_FOUND_MESSAGE);
    }

    if (options.requireActiveOrg) {
      if (
        !org ||
        org.deletedAt !== null ||
        org.type !== OrganizationType.CLIENT
      ) {
        throw new NotFoundException(MAINTENANCE_TASK_NOT_FOUND_MESSAGE);
      }
      if (org.status !== OrganizationStatus.ACTIVE) {
        throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
      }
    }
  }

  /**
   * Registra un intento de acceso cross-tenant fuera de transacción.
   */
  async recordCrossTenantDenied(
    auth: AuthContext,
    entityType: 'Organization' | 'MaintenanceTask',
    entityId: string,
    context?: MaintenanceRequestContext,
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
            : { attemptedMaintenanceTaskId: entityId }),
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

  private assertAuthenticatedTenantContext(auth: AuthContext): void {
    if (auth.platformRole === Role.PLATFORM_ADMIN) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    if (!auth.orgId || !auth.role || !auth.mspId) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    if (!isMspStaffRole(auth.role) && !isClientRole(auth.role)) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }
  }

  private assertRoleForTaskOperation(
    auth: AuthContext,
    options: { requireWrite?: boolean; requireDelete?: boolean },
  ): void {
    this.assertAuthenticatedTenantContext(auth);

    if (options.requireDelete && auth.role !== Role.MSP_ADMIN) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    if (options.requireWrite && !isMspStaffRole(auth.role!)) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }
  }

  private async resolveForMspMutation(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { requireActive: boolean; manager?: EntityManager },
    context?: MaintenanceRequestContext,
  ): Promise<ResolvedMaintenanceScope> {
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

  private async resolveForMspList(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { manager?: EntityManager },
    context?: MaintenanceRequestContext,
  ): Promise<ResolvedMaintenanceListScope> {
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

  private async resolveForClientSession(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { requireActive: boolean; manager?: EntityManager },
    context?: MaintenanceRequestContext,
  ): Promise<ResolvedMaintenanceScope> {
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

  private async resolveForClientList(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    context?: MaintenanceRequestContext,
  ): Promise<ResolvedMaintenanceListScope> {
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

  private async findOrganization(
    id: string,
    manager?: EntityManager,
    withDeleted = false,
  ): Promise<Organization | null> {
    const repo = manager
      ? manager.getRepository(Organization)
      : this.organizationRepository;

    return repo.findOne({
      where: { id },
      withDeleted,
    });
  }
}
