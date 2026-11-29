import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import {
  computeUpcomingWindowEnd,
  mapAssetsSummary,
  mapMaintenanceSummary,
  mapOrganizationsSummary,
  mapTicketsSummary,
  type RawAssetsSummaryRow,
  type RawMaintenanceSummaryRow,
  type RawOrganizationsSummaryRow,
  type RawTicketsSummaryRow,
} from './dashboard-rules.js';
import {
  DashboardScopeService,
  type DashboardRequestContext,
  type ResolvedDashboardScope,
} from './dashboard-scope.service.js';
import { ORGANIZATION_NOT_FOUND_MESSAGE } from './dashboard.constants.js';
import { DashboardResponseDto } from './dto/dashboard-response.dto.js';
import { GetDashboardQueryDto } from './dto/get-dashboard-query.dto.js';

type DashboardTransactionResult =
  | {
      status: 'ok';
      resolvedScope: ResolvedDashboardScope;
      organizationsRow: RawOrganizationsSummaryRow | null | undefined;
      assetsRow: RawAssetsSummaryRow | undefined;
      ticketsRow: RawTicketsSummaryRow | undefined;
      maintenanceRow: RawMaintenanceSummaryRow | undefined;
    }
  | {
      status: 'not_found';
    }
  | {
      status: 'cross_tenant_denied';
      attemptedOrganizationId: string;
    };

@Injectable()
export class DashboardService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly dashboardScopeService: DashboardScopeService,
  ) {}

  /**
   * Genera el resumen operativo del dashboard en un único snapshot MVCC
   * REPEATABLE READ READ ONLY, ejecutando las consultas secuencialmente.
   */
  async getSummary(
    auth: AuthContext,
    query: GetDashboardQueryDto,
    context?: DashboardRequestContext,
  ): Promise<DashboardResponseDto> {
    const initialResolution =
      await this.dashboardScopeService.resolveInitialScope(
        auth,
        query.organizationId,
        context,
      );

    const now = new Date();
    const upcomingEnd = computeUpcomingWindowEnd(now);

    const txResult =
      await this.dataSource.transaction<DashboardTransactionResult>(
        'REPEATABLE READ',
        async (manager) => {
          await manager.query('SET TRANSACTION READ ONLY');

          let resolvedScope: ResolvedDashboardScope;
          if (initialResolution.kind === 'requires_msp_org_lookup') {
            const lookupResult =
              await this.dashboardScopeService.resolveMspOrganizationInTransaction(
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
          const organizationsRow =
            resolvedScope.scope === 'MSP'
              ? await this.queryOrganizationsSummary(
                  manager,
                  resolvedScope.mspId,
                )
              : null;

          const assetsRow = await this.queryAssetsSummary(
            manager,
            resolvedScope,
          );
          const ticketsRow = await this.queryTicketsSummary(
            manager,
            resolvedScope,
          );
          const maintenanceRow = await this.queryMaintenanceSummary(
            manager,
            resolvedScope,
            now,
            upcomingEnd,
          );

          return {
            status: 'ok',
            resolvedScope,
            organizationsRow,
            assetsRow,
            ticketsRow,
            maintenanceRow,
          };
        },
      );

    if (txResult.status === 'cross_tenant_denied') {
      await this.dashboardScopeService.recordCrossTenantDenied(
        auth,
        txResult.attemptedOrganizationId,
        context,
      );
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    if (txResult.status === 'not_found') {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    return Object.assign(new DashboardResponseDto(), {
      scope: txResult.resolvedScope.scope,
      organizationId: txResult.resolvedScope.organizationId,
      generatedAt: now.toISOString(),
      organizations:
        txResult.resolvedScope.scope === 'MSP'
          ? mapOrganizationsSummary(txResult.organizationsRow)
          : null,
      assets: mapAssetsSummary(txResult.assetsRow),
      tickets: mapTicketsSummary(txResult.ticketsRow),
      maintenance: mapMaintenanceSummary(txResult.maintenanceRow),
    });
  }

  private async queryOrganizationsSummary(
    manager: EntityManager,
    mspId: string,
  ): Promise<RawOrganizationsSummaryRow | undefined> {
    const sql = `
      SELECT
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE o.status = 'ACTIVE') AS active,
        COUNT(*) FILTER (WHERE o.status = 'SUSPENDED') AS suspended
      FROM organizations o
      WHERE o.msp_id = $1
        AND o.type = 'CLIENT'
        AND o.deleted_at IS NULL
    `;

    const rows = await manager.query<RawOrganizationsSummaryRow[]>(sql, [
      mspId,
    ]);
    return rows[0];
  }

  private async queryAssetsSummary(
    manager: EntityManager,
    scope: ResolvedDashboardScope,
  ): Promise<RawAssetsSummaryRow | undefined> {
    const params: unknown[] = [scope.mspId];
    const conditions = [
      'a.deleted_at IS NULL',
      'o.deleted_at IS NULL',
      "o.type = 'CLIENT'",
      'o.msp_id = $1',
    ];

    if (scope.scope === 'CLIENT' && scope.organizationId !== null) {
      params.push(scope.organizationId);
      conditions.push(`o.id = $${params.length}`);
      conditions.push(`a.organization_id = $${params.length}`);
    }

    const sql = `
      SELECT
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE a.assigned_user_id IS NULL AND a.status <> 'RETIRED') AS unassigned,
        COUNT(*) FILTER (WHERE a.status = 'ACTIVE') AS status_active,
        COUNT(*) FILTER (WHERE a.status = 'IN_STOCK') AS status_in_stock,
        COUNT(*) FILTER (WHERE a.status = 'IN_MAINTENANCE') AS status_in_maintenance,
        COUNT(*) FILTER (WHERE a.status = 'RETIRED') AS status_retired,
        COUNT(*) FILTER (WHERE a.category = 'WORKSTATION') AS category_workstation,
        COUNT(*) FILTER (WHERE a.category = 'LAPTOP') AS category_laptop,
        COUNT(*) FILTER (WHERE a.category = 'SERVER') AS category_server,
        COUNT(*) FILTER (WHERE a.category = 'NETWORK') AS category_network,
        COUNT(*) FILTER (WHERE a.category = 'PRINTER') AS category_printer,
        COUNT(*) FILTER (WHERE a.category = 'PERIPHERAL') AS category_peripheral,
        COUNT(*) FILTER (WHERE a.category = 'MOBILE') AS category_mobile,
        COUNT(*) FILTER (WHERE a.category = 'OTHER') AS category_other
      FROM assets a
      INNER JOIN organizations o ON o.id = a.organization_id
      WHERE ${conditions.join(' AND ')}
    `;

    const rows = await manager.query<RawAssetsSummaryRow[]>(sql, params);
    return rows[0];
  }

  private async queryTicketsSummary(
    manager: EntityManager,
    scope: ResolvedDashboardScope,
  ): Promise<RawTicketsSummaryRow | undefined> {
    const params: unknown[] = [scope.mspId];
    const conditions = [
      't.deleted_at IS NULL',
      't.msp_id = $1',
      'o.deleted_at IS NULL',
      "o.type = 'CLIENT'",
      'o.msp_id = $1',
    ];

    if (scope.scope === 'CLIENT' && scope.organizationId !== null) {
      params.push(scope.organizationId);
      conditions.push(`o.id = $${params.length}`);
      conditions.push(`t.organization_id = $${params.length}`);
    }

    if (scope.requesterUserId !== null) {
      params.push(scope.requesterUserId);
      conditions.push(`t.requester_id = $${params.length}`);
    }

    const sql = `
      SELECT
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT')) AS open,
        COUNT(*) FILTER (WHERE t.assigned_to_id IS NULL AND t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT')) AS unassigned,
        COUNT(*) FILTER (WHERE t.status = 'OPEN') AS status_open,
        COUNT(*) FILTER (WHERE t.status = 'IN_PROGRESS') AS status_in_progress,
        COUNT(*) FILTER (WHERE t.status = 'WAITING_CLIENT') AS status_waiting_client,
        COUNT(*) FILTER (WHERE t.status = 'RESOLVED') AS status_resolved,
        COUNT(*) FILTER (WHERE t.status = 'CLOSED') AS status_closed,
        COUNT(*) FILTER (WHERE t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT') AND t.priority = 'LOW') AS priority_low,
        COUNT(*) FILTER (WHERE t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT') AND t.priority = 'MEDIUM') AS priority_medium,
        COUNT(*) FILTER (WHERE t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT') AND t.priority = 'HIGH') AS priority_high,
        COUNT(*) FILTER (WHERE t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING_CLIENT') AND t.priority = 'URGENT') AS priority_urgent
      FROM tickets t
      INNER JOIN organizations o ON o.id = t.organization_id
      WHERE ${conditions.join(' AND ')}
    `;

    const rows = await manager.query<RawTicketsSummaryRow[]>(sql, params);
    return rows[0];
  }

  private async queryMaintenanceSummary(
    manager: EntityManager,
    scope: ResolvedDashboardScope,
    now: Date,
    upcomingEnd: Date,
  ): Promise<RawMaintenanceSummaryRow | undefined> {
    const params: unknown[] = [scope.mspId, now, upcomingEnd];
    const conditions = [
      'm.deleted_at IS NULL',
      'm.msp_id = $1',
      'o.deleted_at IS NULL',
      "o.type = 'CLIENT'",
      'o.msp_id = $1',
    ];

    if (scope.scope === 'CLIENT' && scope.organizationId !== null) {
      params.push(scope.organizationId);
      conditions.push(`o.id = $${params.length}`);
      conditions.push(`m.organization_id = $${params.length}`);
    }

    const sql = `
      SELECT
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE m.status IN ('SCHEDULED', 'IN_PROGRESS') AND m.scheduled_at < $2) AS overdue,
        COUNT(*) FILTER (WHERE m.status = 'SCHEDULED' AND m.scheduled_at >= $2 AND m.scheduled_at <= $3) AS upcoming_7d,
        COUNT(*) FILTER (WHERE m.assigned_to_id IS NULL AND m.status IN ('SCHEDULED', 'IN_PROGRESS')) AS unassigned,
        COUNT(*) FILTER (WHERE m.status = 'SCHEDULED') AS status_scheduled,
        COUNT(*) FILTER (WHERE m.status = 'IN_PROGRESS') AS status_in_progress,
        COUNT(*) FILTER (WHERE m.status = 'COMPLETED') AS status_completed,
        COUNT(*) FILTER (WHERE m.status = 'CANCELLED') AS status_cancelled,
        COUNT(*) FILTER (WHERE m.status IN ('SCHEDULED', 'IN_PROGRESS') AND m.priority = 'LOW') AS priority_low,
        COUNT(*) FILTER (WHERE m.status IN ('SCHEDULED', 'IN_PROGRESS') AND m.priority = 'MEDIUM') AS priority_medium,
        COUNT(*) FILTER (WHERE m.status IN ('SCHEDULED', 'IN_PROGRESS') AND m.priority = 'HIGH') AS priority_high,
        COUNT(*) FILTER (WHERE m.status IN ('SCHEDULED', 'IN_PROGRESS') AND m.priority = 'URGENT') AS priority_urgent
      FROM maintenance_tasks m
      INNER JOIN organizations o ON o.id = m.organization_id
      WHERE ${conditions.join(' AND ')}
    `;

    const rows = await manager.query<RawMaintenanceSummaryRow[]>(sql, params);
    return rows[0];
  }
}
