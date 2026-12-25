import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrganizationOption, UserSummary } from '@/api/generated';
import { useAuthStore } from '@/stores/auth.store';
import { maintenanceApi } from '../api/maintenance-api';
import {
  useCreateMaintenanceTask,
  useDeleteMaintenanceTask,
  useMaintenanceList,
  useUpdateMaintenanceTask,
} from './use-maintenance';

vi.mock('../api/maintenance-api', () => ({
  MAINTENANCE_PAGE_SIZE: 20,
  maintenanceApi: {
    listMaintenanceTasks: vi.fn(),
    getMaintenanceTask: vi.fn(),
    createMaintenanceTask: vi.fn(),
    updateMaintenanceTask: vi.fn(),
    deleteMaintenanceTask: vi.fn(),
  },
}));

const mspOrg: OrganizationOption = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Nexo MSP',
  slug: 'nexo-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const user: UserSummary = {
  id: '99999999-9999-4999-8999-999999999999',
  email: 'admin@nexoit.local',
  fullName: 'Admin MSP',
  platformRole: null,
};

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe('useMaintenance hooks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt-token',
      user,
      activeOrganization: mspOrg,
      organizations: [mspOrg],
    });
  });

  it('useMaintenanceList consulta cuando está autenticado y no hay transición de contexto', async () => {
    vi.mocked(maintenanceApi.listMaintenanceTasks).mockResolvedValueOnce({
      items: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });

    const { result } = renderHook(
      () => useMaintenanceList({ page: 1, limit: 20, overdue: true }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(maintenanceApi.listMaintenanceTasks).toHaveBeenCalledTimes(1);
  });

  it('useCreateMaintenanceTask, useUpdateMaintenanceTask y useDeleteMaintenanceTask invocan la API', async () => {
    vi.mocked(maintenanceApi.createMaintenanceTask).mockResolvedValueOnce({
      id: 'm1',
    } as never);
    vi.mocked(maintenanceApi.updateMaintenanceTask).mockResolvedValueOnce({
      id: 'm1',
    } as never);
    vi.mocked(maintenanceApi.deleteMaintenanceTask).mockResolvedValueOnce();

    const wrapper = createWrapper();
    const createHook = renderHook(() => useCreateMaintenanceTask(), {
      wrapper,
    });
    const updateHook = renderHook(() => useUpdateMaintenanceTask(), {
      wrapper,
    });
    const deleteHook = renderHook(() => useDeleteMaintenanceTask(), {
      wrapper,
    });

    await createHook.result.current.mutateAsync({
      organizationId: '22222222-2222-4222-8222-222222222222',
      title: 'Chequeo mensual',
      priority: 'MEDIUM',
      frequency: 'NONE',
      scheduledAt: '2026-12-20T12:00:00.000Z',
    });
    expect(maintenanceApi.createMaintenanceTask).toHaveBeenCalledTimes(1);

    await updateHook.result.current.mutateAsync({
      id: 'm1',
      payload: { status: 'IN_PROGRESS' },
    });
    expect(maintenanceApi.updateMaintenanceTask).toHaveBeenCalledWith('m1', {
      status: 'IN_PROGRESS',
    });

    await deleteHook.result.current.mutateAsync('m1');
    expect(maintenanceApi.deleteMaintenanceTask).toHaveBeenCalledWith('m1');
  });
});
