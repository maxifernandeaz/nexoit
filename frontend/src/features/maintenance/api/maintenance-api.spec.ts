import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/api/client';
import { maintenanceApi } from './maintenance-api';

vi.mock('@/api/client', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

describe('maintenanceApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('listMaintenanceTasks envía filtros válidos y nunca combina assignedToId con unassigned', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: {
        items: [],
        meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      },
    });

    await maintenanceApi.listMaintenanceTasks({
      page: 1,
      limit: 20,
      assignedToId: '11111111-1111-4111-8111-111111111111',
      unassigned: true,
      overdue: true,
      search: '  MNT-0001  ',
    });

    expect(apiClient.get).toHaveBeenCalledWith('/maintenance', {
      params: {
        page: 1,
        limit: 20,
        assignedToId: '11111111-1111-4111-8111-111111111111',
        overdue: true,
        search: 'MNT-0001',
      },
      signal: undefined,
    });
  });

  it('ejecuta getMaintenanceTask, createMaintenanceTask, updateMaintenanceTask y deleteMaintenanceTask', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { id: 'm1' } });
    vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { id: 'm1' } });
    vi.mocked(apiClient.patch).mockResolvedValueOnce({ data: { id: 'm1' } });
    vi.mocked(apiClient.delete).mockResolvedValueOnce({ data: undefined });

    await maintenanceApi.getMaintenanceTask('m1');
    expect(apiClient.get).toHaveBeenCalledWith('/maintenance/m1', {
      signal: undefined,
    });

    await maintenanceApi.createMaintenanceTask({
      title: 'Revisión mensual',
      priority: 'MEDIUM',
      frequency: 'NONE',
      scheduledAt: '2026-12-20T12:00:00.000Z',
    });
    expect(apiClient.post).toHaveBeenCalledWith('/maintenance', {
      title: 'Revisión mensual',
      priority: 'MEDIUM',
      frequency: 'NONE',
      scheduledAt: '2026-12-20T12:00:00.000Z',
    });

    await maintenanceApi.updateMaintenanceTask('m1', { status: 'IN_PROGRESS' });
    expect(apiClient.patch).toHaveBeenCalledWith('/maintenance/m1', {
      status: 'IN_PROGRESS',
    });

    await maintenanceApi.deleteMaintenanceTask('m1');
    expect(apiClient.delete).toHaveBeenCalledWith('/maintenance/m1');
  });
});
