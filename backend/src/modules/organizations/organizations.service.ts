import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import {
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { AuditService } from '../audit/audit.service.js';
import {
  ACCESS_DENIED_MESSAGE,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  escapeLikePattern,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from './organizations.constants.js';
import type { ListOrganizationsQueryDto } from './dto/list-organizations-query.dto.js';
import type { OrganizationListResponseDto } from './dto/organization-list-response.dto.js';
import type { OrganizationResponseDto } from './dto/organization-response.dto.js';

export type OrganizationActor =
  | { mode: 'PLATFORM'; userId: string }
  | { mode: 'MSP'; userId: string; mspId: string };

export type OrganizationRequestContext = {
  ipAddress: string | null;
  userAgent: string | null;
  method?: string;
};

@Injectable()
export class OrganizationsService {
  private readonly logger = new Logger(OrganizationsService.name);

  constructor(
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Deriva el modo del actor a partir del contexto autenticado y validado.
   * - Modo PLATFORM: PLATFORM_ADMIN sin organización activa ni rol de tenant.
   * - Modo MSP: MSP_ADMIN con su MSP activa seleccionada (orgId === mspId).
   * Cualquier otra combinación recibe HTTP 403.
   */
  deriveActor(authContext?: AuthContext): OrganizationActor {
    if (!authContext) {
      throw new ForbiddenException({
        statusCode: 403,
        message: ACCESS_DENIED_MESSAGE,
      });
    }

    if (
      authContext.platformRole === Role.PLATFORM_ADMIN &&
      authContext.orgId === null &&
      authContext.mspId === null &&
      authContext.role === null
    ) {
      return {
        mode: 'PLATFORM',
        userId: authContext.userId,
      };
    }

    if (
      authContext.platformRole === null &&
      authContext.orgId !== null &&
      authContext.mspId !== null &&
      authContext.orgId === authContext.mspId &&
      authContext.role === Role.MSP_ADMIN
    ) {
      return {
        mode: 'MSP',
        userId: authContext.userId,
        mspId: authContext.mspId,
      };
    }

    throw new ForbiddenException({
      statusCode: 403,
      message: ACCESS_DENIED_MESSAGE,
    });
  }

  /**
   * Resuelve la organización objetivo dentro del ámbito del actor.
   * - Si no existe o está eliminada lógicamente: HTTP 404 (sin auditoría).
   * - Si existe pero queda fuera del ámbito del actor: HTTP 404 + auditoría `auth.cross_tenant_denied`.
   * - Si está dentro de ámbito (incluso si está SUSPENDED): retorna la entidad Organization.
   */
  async resolveTarget(
    actor: OrganizationActor,
    targetId: string,
    context?: OrganizationRequestContext,
    manager?: EntityManager,
  ): Promise<Organization> {
    const repository = manager
      ? manager.getRepository(Organization)
      : this.organizationRepository;

    const target = await repository.findOne({
      where: { id: targetId },
      withDeleted: true,
    });

    if (!target || target.deletedAt !== null) {
      throw new NotFoundException({
        statusCode: 404,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
      });
    }

    const isAllowed = this.isTargetInScope(actor, target);

    if (!isAllowed) {
      await this.recordCrossTenantDenied(actor, target.id, context);
      throw new NotFoundException({
        statusCode: 404,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
      });
    }

    return target;
  }

  /**
   * Comprueba si una organización objetivo se encuentra dentro del ámbito de acceso del actor.
   */
  isTargetInScope(actor: OrganizationActor, target: Organization): boolean {
    if (actor.mode === 'PLATFORM') {
      return target.type === OrganizationType.MSP;
    }

    // Modo MSP
    if (target.type === OrganizationType.MSP) {
      return target.id === actor.mspId;
    }

    if (target.type === OrganizationType.CLIENT) {
      return target.mspId === actor.mspId;
    }

    return false;
  }

  /**
   * Valida que el actor tenga permisos para modificar el ciclo de vida (suspend, reactivate, delete)
   * del objetivo. MSP_ADMIN no puede suspender, reactivar ni eliminar su propia MSP (HTTP 403).
   */
  assertCanManageLifecycle(
    actor: OrganizationActor,
    target: Organization,
  ): void {
    if (actor.mode === 'MSP' && target.id === actor.mspId) {
      throw new ForbiddenException({
        statusCode: 403,
        message: ACCESS_DENIED_MESSAGE,
      });
    }
  }

  /**
   * Lista organizaciones dentro del ámbito de aislamiento del actor con paginación,
   * filtros opcionales y orden determinista (name ASC, id ASC).
   */
  async list(
    actor: OrganizationActor,
    query: ListOrganizationsQueryDto,
  ): Promise<OrganizationListResponseDto> {
    const page = query.page ?? DEFAULT_PAGE;
    const limit = query.limit ?? DEFAULT_LIMIT;
    const skip = (page - 1) * limit;

    const qb = this.organizationRepository
      .createQueryBuilder('org')
      .where('org.deletedAt IS NULL');

    if (actor.mode === 'PLATFORM') {
      qb.andWhere('org.type = :mspType', {
        mspType: OrganizationType.MSP,
      });
    } else {
      qb.andWhere(
        '((org.id = :mspId AND org.type = :mspType) OR (org.type = :clientType AND org.mspId = :mspId))',
        {
          mspId: actor.mspId,
          mspType: OrganizationType.MSP,
          clientType: OrganizationType.CLIENT,
        },
      );
    }

    if (query.status) {
      qb.andWhere('org.status = :status', { status: query.status });
    }

    if (query.search) {
      const escaped = escapeLikePattern(query.search);
      qb.andWhere(
        '(org.name ILIKE :searchPattern ESCAPE \'\\\' OR org.slug ILIKE :searchPattern ESCAPE \'\\\')',
        { searchPattern: `%${escaped}%` },
      );
    }

    qb.orderBy('org.name', 'ASC').addOrderBy('org.id', 'ASC');
    qb.skip(skip).take(limit);

    const [items, total] = await qb.getManyAndCount();
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return {
      items: items.map((org) => this.toResponseDto(org)),
      meta: {
        page,
        limit,
        total,
        totalPages,
      },
    };
  }

  /**
   * Mapea una entidad Organization a su DTO contractual de respuesta,
   * serializando fechas a ISO 8601 y omitiendo deletedAt y relaciones internas.
   */
  toResponseDto(org: Organization): OrganizationResponseDto {
    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      type: org.type,
      status: org.status,
      mspId: org.mspId,
      createdAt: org.createdAt.toISOString(),
      updatedAt: org.updatedAt.toISOString(),
    };
  }

  /**
   * Registra el evento de auditoría `auth.cross_tenant_denied` fuera de la transacción.
   * Si la escritura falla, se loguea pero no se interrumpe el error 404.
   */
  private async recordCrossTenantDenied(
    actor: OrganizationActor,
    attemptedOrganizationId: string,
    context?: OrganizationRequestContext,
  ): Promise<void> {
    try {
      await this.auditService.record({
        action: 'auth.cross_tenant_denied',
        entityType: 'Organization',
        entityId: attemptedOrganizationId,
        actorUserId: actor.userId,
        organizationId: null,
        metadata: {
          attemptedOrganizationId,
          method: context?.method?.toUpperCase() ?? 'UNKNOWN',
          actorMode: actor.mode,
        },
        ipAddress: context?.ipAddress ?? null,
        userAgent: context?.userAgent ?? null,
      });
    } catch (auditError) {
      this.logger.error(
        `Error registrando auditoría cross-tenant para la organización ${attemptedOrganizationId}`,
        auditError,
      );
    }
  }
}
