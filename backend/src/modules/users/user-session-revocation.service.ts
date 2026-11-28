import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { RefreshToken } from '../../database/entities/refresh-token.entity.js';
import { SessionService } from '../auth/session.service.js';

export type UserSessionRevocationResult = {
  revokedTenantSessions: number;
  revokedPendingSessions: number;
};

@Injectable()
export class UserSessionRevocationService {
  constructor(private readonly sessionService: SessionService) {}

  /**
   * Revoca los refresh tokens activos (`revokedAt IS NULL`) de un usuario específico
   * en las organizaciones indicadas dentro de la transacción actual, sin afectar
   * sesiones de otros usuarios. Si el usuario no conserva ninguna otra organización
   * seleccionable, revoca también sus tokens pendientes (`organizationId IS NULL`).
   */
  async revokeForUserInOrganizations(
    manager: EntityManager,
    userId: string,
    organizationIds: string[],
    now: Date = new Date(),
  ): Promise<UserSessionRevocationResult> {
    if (organizationIds.length === 0) {
      return {
        revokedTenantSessions: 0,
        revokedPendingSessions: 0,
      };
    }

    const tenantResult = await manager
      .createQueryBuilder()
      .update(RefreshToken)
      .set({ revokedAt: now })
      .where('userId = :userId', { userId })
      .andWhere('organizationId IN (:...organizationIds)', { organizationIds })
      .andWhere('revokedAt IS NULL')
      .execute();

    const revokedTenantSessions = tenantResult.affected ?? 0;

    const selectableOrganizations =
      await this.sessionService.getSelectableOrganizations(userId, manager);
    const affectedSet = new Set(organizationIds);
    const hasRemainingSelectableOrg = selectableOrganizations.some(
      (org) => !affectedSet.has(org.id),
    );

    let revokedPendingSessions = 0;
    if (!hasRemainingSelectableOrg) {
      const pendingResult = await manager
        .createQueryBuilder()
        .update(RefreshToken)
        .set({ revokedAt: now })
        .where('userId = :userId', { userId })
        .andWhere('organizationId IS NULL')
        .andWhere('revokedAt IS NULL')
        .execute();

      revokedPendingSessions = pendingResult.affected ?? 0;
    }

    return {
      revokedTenantSessions,
      revokedPendingSessions,
    };
  }

  /**
   * Revoca todas las familias de refresh tokens activas (`revokedAt IS NULL`)
   * de un usuario específico (incluidas las sesiones pendientes sin organización)
   * dentro de la transacción actual.
   */
  async revokeAllForUser(
    manager: EntityManager,
    userId: string,
    now: Date = new Date(),
  ): Promise<number> {
    const result = await manager
      .createQueryBuilder()
      .update(RefreshToken)
      .set({ revokedAt: now })
      .where('userId = :userId', { userId })
      .andWhere('revokedAt IS NULL')
      .execute();

    return result.affected ?? 0;
  }
}
