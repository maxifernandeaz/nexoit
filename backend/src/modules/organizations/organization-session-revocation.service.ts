import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { RefreshToken } from '../../database/entities/refresh-token.entity.js';
import { SessionService } from '../auth/session.service.js';

export type SuspensionRevocationResult = {
  revokedTenantSessions: number;
  revokedPendingSessions: number;
};

@Injectable()
export class OrganizationSessionRevocationService {
  constructor(private readonly sessionService: SessionService) {}

  /**
   * Revoca todos los refresh tokens activos (`revokedAt IS NULL`) asociados
   * a las organizaciones indicadas dentro de la transacción actual.
   */
  async revokeActiveTenantTokens(
    manager: EntityManager,
    organizationIds: string[],
    now: Date = new Date(),
  ): Promise<number> {
    if (organizationIds.length === 0) {
      return 0;
    }

    const result = await manager
      .createQueryBuilder()
      .update(RefreshToken)
      .set({ revokedAt: now })
      .where('organizationId IN (:...organizationIds)', { organizationIds })
      .andWhere('revokedAt IS NULL')
      .execute();

    return result.affected ?? 0;
  }

  /**
   * Revoca los refresh tokens ligados a las organizaciones afectadas y,
   * para cada usuario afectado, revoca sus tokens pendientes (`organizationId IS NULL`)
   * únicamente si no conserva ninguna organización seleccionable fuera del ámbito afectado.
   */
  async revokeForSuspension(
    manager: EntityManager,
    affectedOrganizationIds: string[],
    affectedUserIds: string[],
  ): Promise<SuspensionRevocationResult> {
    const now = new Date();
    const revokedTenantSessions = await this.revokeActiveTenantTokens(
      manager,
      affectedOrganizationIds,
      now,
    );

    if (affectedUserIds.length === 0) {
      return {
        revokedTenantSessions,
        revokedPendingSessions: 0,
      };
    }

    const affectedSet = new Set(affectedOrganizationIds);
    let revokedPendingSessions = 0;

    for (const userId of affectedUserIds) {
      const selectableOrganizations =
        await this.sessionService.getSelectableOrganizations(userId, manager);
      const hasRemainingSelectableOrg = selectableOrganizations.some(
        (org) => !affectedSet.has(org.id),
      );

      if (!hasRemainingSelectableOrg) {
        const pendingResult = await manager
          .createQueryBuilder()
          .update(RefreshToken)
          .set({ revokedAt: now })
          .where('userId = :userId', { userId })
          .andWhere('organizationId IS NULL')
          .andWhere('revokedAt IS NULL')
          .execute();

        revokedPendingSessions += pendingResult.affected ?? 0;
      }
    }

    return {
      revokedTenantSessions,
      revokedPendingSessions,
    };
  }
}
