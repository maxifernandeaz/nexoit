import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/api/client';
import type { DashboardResponse } from '@/api/generated';
import { dashboardApi, getDashboardSummary } from './dashboard-api';

vi.mock('@/api/client', () => ({
  apiClient: {
    get: vi.fn(),
  },
}));

const MOCK_DASHBOARD_RESPONSE: DashboardResponse = {
  scope: 'MSP',
  organizationId: null,
  generatedAt: '2026-12-15T12:00:00.000Z',
  organizations: {
    total: 5,
    active: 4,
    suspended: 1,
  },
  assets: {
    total: 20,
    unassigned: 3,
    byStatus: {
      ACTIVE: 14,
      IN_STOCK: 3,
      IN_MAINTENANCE: 2,
      RETIRED: 1,
    },
    byCategory: {
      WORKSTATION: 6,
      LAPTOP: 8,
      SERVER: 2,
      NETWORK: 2,
      PRINTER: 1,
      PERIPHERAL: 1,
      MOBILE: 0,
      OTHER: 0,
    },
  },
  tickets: {
    total: 18,
    open: 7,
    unassigned: 2,
    byStatus: {
      OPEN: 3,
      IN_PROGRESS: 3,
      WAITING_CLIENT: 1,
      RESOLVED: 5,
      CLOSED: 6,
    },
    byPriority: {
      LOW: 1,
      MEDIUM: 3,
      HIGH: 2,
      URGENT: 1,
    },
  },
  maintenance: {
    total: 12,
    overdue: 2,
    upcoming7d: 4,
    unassigned: 1,
    byStatus: {
      SCHEDULED: 5,
      IN_PROGRESS: 2,
      COMPLETED: 4,
      CANCELLED: 1,
    },
    byPriority: {
      LOW: 2,
      MEDIUM: 3,
      HIGH: 1,
      URGENT: 1,
    },
  },
};

describe('dashboardApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('consulta GET /dashboard sin params cuando no hay organizationId', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: MOCK_DASHBOARD_RESPONSE,
    });

    const result = await getDashboardSummary();

    expect(apiClient.get).toHaveBeenCalledWith('/dashboard', {
      signal: undefined,
    });
    expect(result).toEqual(MOCK_DASHBOARD_RESPONSE);
  });

  it('omite organizationId cuando llega vacío o solo espacios', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: MOCK_DASHBOARD_RESPONSE,
    });

    await dashboardApi.getDashboardSummary({ organizationId: '   ' });

    expect(apiClient.get).toHaveBeenCalledWith('/dashboard', {
      signal: undefined,
    });
  });

  it('envía organizationId normalizado y signal cuando se proporcionan', async () => {
    const controller = new AbortController();
    const orgId = '11111111-1111-4111-8111-111111111111';
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: {
        ...MOCK_DASHBOARD_RESPONSE,
        scope: 'CLIENT',
        organizationId: orgId,
        organizations: null,
      },
    });

    await dashboardApi.getDashboardSummary(
      { organizationId: ` ${orgId} ` },
      controller.signal,
    );

    expect(apiClient.get).toHaveBeenCalledWith('/dashboard', {
      params: { organizationId: orgId },
      signal: controller.signal,
    });
  });
});
