import {
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, SelectQueryBuilder } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import { AuditLog } from '../../database/entities/audit-log.entity.js';
import { OrganizationType, Role } from '../../database/entities/enums.js';
import {
  isInternalTicketCommentAuditLog,
  toAuditLogResponseDto,
  toSafeTotalInt,
} from './audit-rules.js';
import {
  AuditScopeService,
  type AuditRequestContext,
  type ResolvedAuditListScope,
} from './audit-scope.service.js';
import {
  AUDIT_LOG_NOT_FOUND_MESSAGE,
  AUDIT_QUERY_ERROR_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  TICKET_COMMENT_ADDED_ACTION,
} from './audit.constants.js';
import {
  AuditLogListMetaDto,
  AuditLogListResponseDto,
  AuditLogResponseDto,
} from './dto/audit-log-response.dto.js';
import {
  ListAuditLogsQueryDto,
  validateListAuditLogsQuery,
  type ValidatedAuditLogsQuery,
} from './dto/list-audit-logs-query.dto.js';

type AuditListTxResult =
  | {
      status: 'ok';
      resolvedScope: ResolvedAuditListScope;
      rows: AuditLog[];
      total: number;
    }
  | {
      status: 'not_found';
    }
  | {
      status: 'cross_tenant_denied';
      attemptedOrganizationId: string;
    };

type AuditFindOneTxResult =
  | {
      status: 'ok';
      auditLog: AuditLog;
    }
  | {
      status: 'not_found';
    }
  | {
      status: 'cross_tenant_denied';
      attemptedAuditLogId: string;
    };

@Injectable()
export class AuditQueryService {
  private readonly logger = new Logger(AuditQueryService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly auditScopeService: AuditScopeService,
  ) {}

  /**
   * Lista registros de auditoría dentro del ámbito autorizado del actor
   * ejecutando todas las consultas secuencialmente dentro de una transacción
   * `REPEATABLE READ` con `SET TRANSACTION READ ONLY`.
   */
  async list(
    auth: AuthContext,
    query: ListAuditLogsQueryDto,
    context?: AuditRequestContext,
  ): Promise<AuditLogListResponseDto> {
    this.auditScopeService.assertAuditAccessContext(auth);
    const validatedQuery = validateListAuditLogsQuery(query);
    const initialResolution =
      await this.auditScopeService.resolveInitialListScope(
        auth,
        query.organizationId,
        context,
      );

    let txResult: AuditListTxResult;
    try {
      txResult = await this.dataSource.transaction<AuditListTxResult>(
        'REPEATABLE READ',
        async (manager) => {
          await manager.query('SET TRANSACTION READ ONLY');

          let resolvedScope: ResolvedAuditListScope;
          if (initialResolution.kind === 'requires_msp_org_lookup') {
            const lookupResult =
              await this.auditScopeService.resolveMspOrganizationInTransaction(
                auth,
                initialResolution.requestedOrganizationId,
                manager,
              );

            if (lookupResult.status !== 'resolved') {
              return lookupResult;
            }

            resolvedScope = lookupResult.resolved;
          } else {
            resolvedScope = initialResolution.resolved;
          }

          // Ejecución estrictamente secuencial sobre el mismo EntityManager/QueryRunner
          const rows = await this.queryAuditLogItems(
            manager,
            resolvedScope,
            query,
            validatedQuery,
          );
          const total = await this.queryAuditLogTotal(
            manager,
            resolvedScope,
            query,
            validatedQuery,
          );

          return {
            status: 'ok',
            resolvedScope,
            rows,
            total,
          };
        },
      );
    } catch (error) {
      return this.handleQueryError(error);
    }

    if (txResult.status === 'cross_tenant_denied') {
      await this.auditScopeService.recordCrossTenantDenied(
        auth,
        'Organization',
        txResult.attemptedOrganizationId,
        context,
      );
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    if (txResult.status === 'not_found') {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    const items = txResult.rows.map((row) =>
      Object.assign(
        new AuditLogResponseDto(),
        toAuditLogResponseDto(row, txResult.resolvedScope.actorRole),
      ),
    );

    const totalPages =
      txResult.total === 0
        ? 0
        : Math.ceil(txResult.total / validatedQuery.limit);

    const meta = Object.assign(new AuditLogListMetaDto(), {
      page: validatedQuery.page,
      limit: validatedQuery.limit,
      total: txResult.total,
      totalPages,
    });

    return Object.assign(new AuditLogListResponseDto(), {
      items,
      meta,
    });
  }

  /**
   * Obtiene el detalle de un registro de auditoría por UUID v4 dentro del
   * ámbito autorizado usando un snapshot `REPEATABLE READ READ ONLY`.
   */
  async findOne(
    auth: AuthContext,
    id: string,
    context?: AuditRequestContext,
  ): Promise<AuditLogResponseDto> {
    const detailScope = this.auditScopeService.assertAuditAccessContext(auth);

    let txResult: AuditFindOneTxResult;
    try {
      txResult = await this.dataSource.transaction<AuditFindOneTxResult>(
        'REPEATABLE READ',
        async (manager) => {
          await manager.query('SET TRANSACTION READ ONLY');

          const auditLog = await manager
            .createQueryBuilder(AuditLog, 'auditLog')
            .withDeleted()
            .leftJoinAndSelect('auditLog.actor', 'actor')
            .leftJoinAndSelect('auditLog.organization', 'organization')
            .where('auditLog.id = :id', { id })
            .getOne();

          if (!auditLog) {
            return { status: 'not_found' };
          }

          if (
            !this.auditScopeService.isAuditLogInScope(detailScope, auditLog)
          ) {
            return {
              status: 'cross_tenant_denied',
              attemptedAuditLogId: id,
            };
          }

          if (
            detailScope.actorRole === Role.CLIENT_ADMIN &&
            isInternalTicketCommentAuditLog(auditLog)
          ) {
            return { status: 'not_found' };
          }

          return {
            status: 'ok',
            auditLog,
          };
        },
      );
    } catch (error) {
      return this.handleQueryError(error);
    }

    if (txResult.status === 'cross_tenant_denied') {
      await this.auditScopeService.recordCrossTenantDenied(
        auth,
        'AuditLog',
        txResult.attemptedAuditLogId,
        context,
      );
      throw new NotFoundException(AUDIT_LOG_NOT_FOUND_MESSAGE);
    }

    if (txResult.status === 'not_found') {
      throw new NotFoundException(AUDIT_LOG_NOT_FOUND_MESSAGE);
    }

    return Object.assign(
      new AuditLogResponseDto(),
      toAuditLogResponseDto(txResult.auditLog, detailScope.actorRole),
    );
  }

  private async queryAuditLogItems(
    manager: EntityManager,
    resolvedScope: ResolvedAuditListScope,
    query: ListAuditLogsQueryDto,
    validatedQuery: ValidatedAuditLogsQuery,
  ): Promise<AuditLog[]> {
    const qb = manager
      .createQueryBuilder(AuditLog, 'auditLog')
      .withDeleted()
      .leftJoinAndSelect('auditLog.actor', 'actor')
      .leftJoinAndSelect('auditLog.organization', 'organization');

    this.applyAuditLogFilters(qb, resolvedScope, query, validatedQuery);

    return qb
      .orderBy('auditLog.createdAt', 'DESC')
      .addOrderBy('auditLog.id', 'DESC')
      .limit(validatedQuery.limit)
      .offset(validatedQuery.offset)
      .getMany();
  }

  private async queryAuditLogTotal(
    manager: EntityManager,
    resolvedScope: ResolvedAuditListScope,
    query: ListAuditLogsQueryDto,
    validatedQuery: ValidatedAuditLogsQuery,
  ): Promise<number> {
    const qb = manager
      .createQueryBuilder(AuditLog, 'auditLog')
      .withDeleted()
      .select('COUNT(*)', 'total');

    if (resolvedScope.kind === 'msp_aggregated') {
      qb.leftJoin('auditLog.organization', 'organization');
    }

    this.applyAuditLogFilters(qb, resolvedScope, query, validatedQuery);

    const rawCount = await qb.getRawOne<{ total?: unknown }>();
    return toSafeTotalInt(rawCount?.total);
  }

  private applyAuditLogFilters(
    qb: SelectQueryBuilder<AuditLog>,
    resolvedScope: ResolvedAuditListScope,
    query: ListAuditLogsQueryDto,
    validatedQuery: ValidatedAuditLogsQuery,
  ): void {
    qb.where('auditLog.organizationId IS NOT NULL');

    if (resolvedScope.kind === 'msp_aggregated') {
      qb.andWhere(
        '(organization.id = :mspId OR (organization.type = :clientOrgType AND organization.mspId = :mspId))',
        {
          mspId: resolvedScope.mspId,
          clientOrgType: OrganizationType.CLIENT,
        },
      );
    } else {
      qb.andWhere('auditLog.organizationId = :scopeOrganizationId', {
        scopeOrganizationId: resolvedScope.organizationId,
      });
    }

    if (resolvedScope.actorRole === Role.CLIENT_ADMIN) {
      qb.andWhere(
        `NOT (auditLog.action = :internalCommentAction AND COALESCE("auditLog"."metadata"->>'isInternal', 'false') = 'true')`,
        {
          internalCommentAction: TICKET_COMMENT_ADDED_ACTION,
        },
      );
    }

    if (query.actorUserId !== undefined) {
      qb.andWhere('auditLog.actorUserId = :actorUserId', {
        actorUserId: query.actorUserId,
      });
    }

    if (query.action !== undefined) {
      qb.andWhere('auditLog.action = :action', {
        action: query.action.trim(),
      });
    }

    if (query.entityType !== undefined) {
      qb.andWhere('auditLog.entityType = :entityType', {
        entityType: query.entityType.trim(),
      });
    }

    if (query.entityId !== undefined) {
      qb.andWhere('auditLog.entityId = :entityId', {
        entityId: query.entityId.trim(),
      });
    }

    if (validatedQuery.fromDate !== undefined) {
      qb.andWhere('auditLog.createdAt >= :fromDate', {
        fromDate: validatedQuery.fromDate,
      });
    }

    if (validatedQuery.toDate !== undefined) {
      qb.andWhere('auditLog.createdAt <= :toDate', {
        toDate: validatedQuery.toDate,
      });
    }
  }

  private handleQueryError(error: unknown): never {
    if (error instanceof HttpException) {
      throw error;
    }

    this.logger.error('Error ejecutando consulta de auditoría', error);
    throw new InternalServerErrorException(AUDIT_QUERY_ERROR_MESSAGE);
  }
}
