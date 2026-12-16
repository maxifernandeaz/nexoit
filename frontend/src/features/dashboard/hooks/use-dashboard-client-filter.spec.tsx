import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiError } from '@/api/error-normalizer';
import type {
  OrganizationOption,
  OrganizationResponse,
  UserSummary,
} from '@/api/generated';
import { organizationsApi } from '@/features/organizations/api/organizations-api';
import { useAuthStore } from '@/stores/auth.store';
import { useDashboardClientFilter } from './use-dashboard-client-filter';

vi.mock(
  '@/features/organizations/api/organizations-api',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('@/features/organizations/api/organizations-api')
      >();
    return {
      ...actual,
      organizationsApi: {
        ...actual.organizationsApi,
        getOrganization: vi.fn(),
      },
    };
  },
);

const MSP_ID = '11111111-1111-4111-8111-111111111111';
const CLIENT_ID = '22222222-2222-4222-8222-222222222222';

const user: UserSummary = {
  id: '99999999-9999-4999-8999-999999999999',
  email: 'user@nexoit.local',
  fullName: 'User',
  platformRole: null,
};

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe('useDashboardClientFilter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('MSP_TECHNICIAN resuelve clientes desde authStore.organizations sin llamar a /api/organizations/:id', () => {
    const mspTech: OrganizationOption = {
      id: MSP_ID,
      name: 'Nexo MSP',
      slug: 'nexo-msp',
      type: 'MSP',
      mspId: null,
      role: 'MSP_TECHNICIAN',
    };
    const clientOpt: OrganizationOption = {
      id: CLIENT_ID,
      name: 'Acme Corp',
      slug: 'acme-corp',
      type: 'CLIENT',
      mspId: MSP_ID,
      role: 'MSP_TECHNICIAN',
    };

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt',
      user,
      activeOrganization: mspTech,
      organizations: [mspTech, clientOpt],
    });

    const { result } = renderHook(() => useDashboardClientFilter(CLIENT_ID), {
      wrapper: createWrapper(),
    });

    expect(result.current.isMspTechnician).toBe(true);
    expect(result.current.selectedOrganizationId).toBe(CLIENT_ID);
    expect(result.current.technicianClientOptions).toHaveLength(1);
    expect(organizationsApi.getOrganization).not.toHaveBeenCalled();
  });

  it('MSP_ADMIN consulta /api/organizations/:id y detecta organización SUSPENDED', async () => {
    const mspAdmin: OrganizationOption = {
      id: MSP_ID,
      name: 'Nexo MSP',
      slug: 'nexo-msp',
      type: 'MSP',
      mspId: null,
      role: 'MSP_ADMIN',
    };

    const suspendedClient: OrganizationResponse = {
      id: CLIENT_ID,
      name: 'Acme Corp',
      slug: 'acme-corp',
      type: 'CLIENT',
      status: 'SUSPENDED',
      mspId: MSP_ID,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    };

    vi.mocked(organizationsApi.getOrganization).mockResolvedValueOnce(
      suspendedClient,
    );

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt',
      user,
      activeOrganization: mspAdmin,
      organizations: [mspAdmin],
    });

    const { result } = renderHook(() => useDashboardClientFilter(CLIENT_ID), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.selectedOrganization?.status).toBe('SUSPENDED');
  });

  it('descarta organizationId con formato UUID inválido y marca hasInvalidOrganizationIdParam', () => {
    const mspAdmin: OrganizationOption = {
      id: MSP_ID,
      name: 'Nexo MSP',
      slug: 'nexo-msp',
      type: 'MSP',
      mspId: null,
      role: 'MSP_ADMIN',
    };

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt',
      user,
      activeOrganization: mspAdmin,
      organizations: [mspAdmin],
    });

    const { result } = renderHook(
      () => useDashboardClientFilter('not-a-uuid'),
      { wrapper: createWrapper() },
    );

    expect(result.current.hasInvalidOrganizationIdParam).toBe(true);
    expect(result.current.selectedOrganizationId).toBeNull();
    expect(organizationsApi.getOrganization).not.toHaveBeenCalled();
  });

  it('descarta organizationId ante 404 en /api/organizations/:id', async () => {
    const mspAdmin: OrganizationOption = {
      id: MSP_ID,
      name: 'Nexo MSP',
      slug: 'nexo-msp',
      type: 'MSP',
      mspId: null,
      role: 'MSP_ADMIN',
    };

    const notFoundError: ApiError = {
      status: 404,
      message: 'Organización no encontrada',
      messages: ['Organización no encontrada'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    };

    vi.mocked(organizationsApi.getOrganization).mockRejectedValueOnce(
      notFoundError,
    );

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt',
      user,
      activeOrganization: mspAdmin,
      organizations: [mspAdmin],
    });

    const { result } = renderHook(() => useDashboardClientFilter(CLIENT_ID), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.selectedOrganizationId).toBeNull();
    expect(result.current.discardedError).not.toBeNull();
    expect(result.current.isError).toBe(false);
  });

  it('en sesión CLIENT deshabilita el selector e ignora rawOrganizationId', () => {
    const clientOrg: OrganizationOption = {
      id: CLIENT_ID,
      name: 'Acme Corp',
      slug: 'acme-corp',
      type: 'CLIENT',
      mspId: MSP_ID,
      role: 'CLIENT_USER',
    };

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt',
      user,
      activeOrganization: clientOrg,
      organizations: [clientOrg],
    });

    const { result } = renderHook(
      () => useDashboardClientFilter('99999999-9999-4999-8999-999999999999'),
      { wrapper: createWrapper() },
    );

    expect(result.current.isMspSession).toBe(false);
    expect(result.current.canSelectClient).toBe(false);
    expect(result.current.selectedOrganizationId).toBe(CLIENT_ID);
    expect(result.current.hasInvalidOrganizationIdParam).toBe(false);
  });
});
