import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/api/client';
import { AUDIT_PAGE_SIZE, auditApi } from './audit-api';

vi.mock('@/api/client', () => ({
  apiClient: {
    get: vi.fn(),
  },
}));

describe('auditApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('listAuditLogs envía filtros válidos, recorta espacios y omite cadenas vacías', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({
      data: {
        items: [],
        meta: { page: 1, limit: AUDIT_PAGE_SIZE, total: 0, totalPages: 0 },
      },
    });

    const controller = new AbortController();
    await auditApi.listAuditLogs(
      {
        page: 2,
        limit: AUDIT_PAGE_SIZE,
        organizationId: '11111111-1111-4111-8111-111111111111',
        actorUserId: '   ',
        action: '  ticket.status_changed  ',
        entityType: '',
        entityId: '  TKT-0001  ',
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-10T23:59:59.000Z',
      },
      controller.signal,
    );

    expect(apiClient.get).toHaveBeenCalledWith('/audit-logs', {
      params: {
        page: 2,
        limit: 20,
        organizationId: '11111111-1111-4111-8111-111111111111',
        action: 'ticket.status_changed',
        entityId: 'TKT-0001',
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-10T23:59:59.000Z',
      },
      signal: controller.signal,
    });
  });

  it('listAuditLogs normaliza page y limit fuera de rango a valores seguros', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({
      data: {
        items: [],
        meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      },
    });

    await auditApi.listAuditLogs({
      page: 0,
      limit: 500,
    });

    expect(apiClient.get).toHaveBeenCalledWith('/audit-logs', {
      params: {
        page: 1,
        limit: 20,
      },
      signal: undefined,
    });
  });

  it('getAuditLog consulta GET /audit-logs/:id con AbortSignal', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({
      data: { id: '22222222-2222-4222-8222-222222222222' },
    });

    const controller = new AbortController();
    const result = await auditApi.getAuditLog(
      '22222222-2222-4222-8222-222222222222',
      controller.signal,
    );

    expect(apiClient.get).toHaveBeenCalledWith(
      '/audit-logs/22222222-2222-4222-8222-222222222222',
      { signal: controller.signal },
    );
    expect(result.id).toBe('22222222-2222-4222-8222-222222222222');
  });
});
