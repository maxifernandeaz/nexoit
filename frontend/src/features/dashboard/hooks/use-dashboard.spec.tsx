import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DashboardResponse,
  OrganizationOption,
  UserSummary,
} from '@/api/generated';
import { useAuthStore } from '@/stores/auth.store';
import { dashboardApi } from '../api/dashboard-api';
import { useDashboardSummary } from './use-dashboard';

vi.mock('../api/dashboard-api', () => ({
  dashboardApi: {
    getDashboardSummary: vi.fn(),
  },
}));

const MSP_ID = '11111111-1111-4111-8111-111111111111';
const CLIENT_ID = '22222222-2222-4222-8222-222222222222';

const user: UserSummary = {
  id: '99999999-9999-4999-8999-999999999999',
  email: 'admin@nexoit.local',
  fullName: 'Admin MSP',
  platformRole: null,
};

const mspOrg: OrganizationOption = {
  id: MSP_ID,
  name: 'Nexo MSP',
  slug: 'nexo-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const mockResponse: DashboardResponse = {
  scope: 'MSP',
  organizationId: null,
  generatedAt: '2026-12-15T12:00:00.000Z',
  organizations: { total: 2, active: 2, suspended: 0 },
  assets: {
    total: 5,
    unassigned: 1,
    byStatus: { ACTIVE: 4, IN_STOCK: 1, IN_MAINTENANCE: 0, RETIRED: 0 },
    byCategory: {
      WORKSTATION: 2,
      LAPTOP: 3,
      SERVER: 0,
      NETWORK: 0,
      PRINTER: 0,
      PERIPHERAL: 0,
      MOBILE: 0,
      OTHER: 0,
    },
  },
  tickets: {
    total: 3,
    open: 1,
    unassigned: 0,
    byStatus: {
      OPEN: 1,
      IN_PROGRESS: 0,
      WAITING_CLIENT: 0,
      RESOLVED: 1,
      CLOSED: 1,
    },
    byPriority: { LOW: 0, MEDIUM: 1, HIGH: 0, URGENT: 0 },
  },
  maintenance: {
    total: 2,
    overdue: 0,
    upcoming7d: 1,
    unassigned: 0,
    byStatus: {
      SCHEDULED: 1,
      IN_PROGRESS: 0,
      COMPLETED: 1,
      CANCELLED: 0,
    },
    byPriority: { LOW: 0, MEDIUM: 1, HIGH: 0, URGENT: 0 },
  },
};

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe('useDashboardSummary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('consulta dashboardApi.getDashboardSummary cuando la sesión está autenticada', async () => {
    vi.mocked(dashboardApi.getDashboardSummary).mockResolvedValueOnce(
      mockResponse,
    );

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt',
      user,
      activeOrganization: mspOrg,
      organizations: [mspOrg],
    });

    const { result } = renderHook(() => useDashboardSummary(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(dashboardApi.getDashboardSummary).toHaveBeenCalledWith(
      undefined,
      expect.any(AbortSignal),
    );
    expect(result.current.data).toEqual(mockResponse);
  });

  it('envía organizationId cuando se especifica', async () => {
    vi.mocked(dashboardApi.getDashboardSummary).mockResolvedValueOnce({
      ...mockResponse,
      scope: 'CLIENT',
      organizationId: CLIENT_ID,
      organizations: null,
    });

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt',
      user,
      activeOrganization: mspOrg,
      organizations: [mspOrg],
    });

    const { result } = renderHook(() => useDashboardSummary(CLIENT_ID), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(dashboardApi.getDashboardSummary).toHaveBeenCalledWith(
      { organizationId: CLIENT_ID },
      expect.any(AbortSignal),
    );
  });

  it('no dispara la consulta durante transición de contexto', () => {
    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: true,
      accessToken: 'jwt',
      user,
      activeOrganization: mspOrg,
      organizations: [mspOrg],
    });

    const { result } = renderHook(() => useDashboardSummary(), {
      wrapper: createWrapper(),
    });

    expect(result.current.fetchStatus).toBe('idle');
    expect(dashboardApi.getDashboardSummary).not.toHaveBeenCalled();
  });
});
