import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import { OrganizationType, Role } from '../../database/entities/enums.js';
import type { SessionService } from '../auth/session.service.js';
import { OrganizationSessionRevocationService } from './organization-session-revocation.service.js';

describe('OrganizationSessionRevocationService', () => {
  let service: OrganizationSessionRevocationService;
  let getSelectableOrganizationsMock: ReturnType<typeof vi.fn>;
  let executeMock: ReturnType<typeof vi.fn>;
  let whereMock: ReturnType<typeof vi.fn>;
  let andWhereMock: ReturnType<typeof vi.fn>;
  let setMock: ReturnType<typeof vi.fn>;
  let updateMock: ReturnType<typeof vi.fn>;
  let mockManager: EntityManager;

  beforeEach(() => {
    getSelectableOrganizationsMock = vi.fn();
    executeMock = vi.fn();
    andWhereMock = vi.fn().mockReturnThis();
    whereMock = vi.fn().mockReturnThis();
    setMock = vi.fn().mockReturnThis();
    updateMock = vi.fn().mockReturnValue({
      set: setMock,
      where: whereMock,
      andWhere: andWhereMock,
      execute: executeMock,
    });

    mockManager = {
      createQueryBuilder: vi.fn().mockReturnValue({
        update: updateMock,
      }),
    } as unknown as EntityManager;

    const sessionService = {
      getSelectableOrganizations: getSelectableOrganizationsMock,
    } as unknown as SessionService;

    service = new OrganizationSessionRevocationService(sessionService);
  });

  it('revokeActiveTenantTokens debe retornar 0 si organizationIds está vacío', async () => {
    const count = await service.revokeActiveTenantTokens(mockManager, []);
    expect(count).toBe(0);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('revokeActiveTenantTokens debe revocar tokens activos con organizationId IN (...) y retornar affected', async () => {
    executeMock.mockResolvedValueOnce({ affected: 3 });

    const count = await service.revokeActiveTenantTokens(mockManager, [
      'client-1',
    ]);

    expect(count).toBe(3);
    expect(whereMock).toHaveBeenCalledWith(
      'organizationId IN (:...organizationIds)',
      { organizationIds: ['client-1'] },
    );
    expect(andWhereMock).toHaveBeenCalledWith('revokedAt IS NULL');
  });

  it('revokeForSuspension debe revocar tokens del tenant y también tokens pendientes si el usuario no conserva otras organizaciones seleccionables', async () => {
    executeMock
      .mockResolvedValueOnce({ affected: 2 }) // tenant tokens
      .mockResolvedValueOnce({ affected: 1 }); // pending tokens for user-1

    getSelectableOrganizationsMock.mockResolvedValueOnce([]);

    const result = await service.revokeForSuspension(
      mockManager,
      ['client-1'],
      ['user-1'],
    );

    expect(result).toEqual({
      revokedTenantSessions: 2,
      revokedPendingSessions: 1,
    });
    expect(getSelectableOrganizationsMock).toHaveBeenCalledWith(
      'user-1',
      mockManager,
    );
    expect(whereMock).toHaveBeenCalledWith('userId = :userId', {
      userId: 'user-1',
    });
    expect(andWhereMock).toHaveBeenCalledWith('organizationId IS NULL');
  });

  it('revokeForSuspension debe conservar tokens pendientes si el usuario conserva otra organización seleccionable fuera del conjunto afectado', async () => {
    executeMock.mockResolvedValueOnce({ affected: 1 });

    getSelectableOrganizationsMock.mockResolvedValueOnce([
      {
        id: 'other-client-2',
        name: 'Otro Cliente',
        slug: 'otro-cliente',
        type: OrganizationType.CLIENT,
        mspId: 'msp-1',
        role: Role.CLIENT_ADMIN,
      },
    ]);

    const result = await service.revokeForSuspension(
      mockManager,
      ['client-1'],
      ['user-1'],
    );

    expect(result).toEqual({
      revokedTenantSessions: 1,
      revokedPendingSessions: 0,
    });
    expect(executeMock).toHaveBeenCalledTimes(1);
  });
});
