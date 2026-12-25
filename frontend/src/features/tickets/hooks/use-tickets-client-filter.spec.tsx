import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  OrganizationOption,
  OrganizationResponse,
  UserSummary,
} from '@/api/generated';
import { organizationsApi } from '@/features/organizations/api/organizations-api';
import { useAuthStore } from '@/stores/auth.store';
import { useTicketsClientFilter } from './use-tickets-client-filter';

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

const user: UserSummary = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'tech@msp.test',
  fullName: 'Técnico MSP',
  platformRole: null,
};

const mspId = '22222222-2222-4222-8222-222222222222';
const clientAId = '33333333-3333-4333-8333-333333333333';

const clientOption: OrganizationOption = {
  id: clientAId,
  name: 'Acme Corp',
  slug: 'acme-corp',
  type: 'CLIENT',
  mspId,
  role: 'MSP_TECHNICIAN',
};

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };
}

describe('useTicketsClientFilter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('para MSP_TECHNICIAN usa authStore.organizations y nunca consulta /api/organizations/:id', () => {
    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      user,
      activeOrganization: {
        id: mspId,
        name: 'Nexo MSP',
        slug: 'nexo-msp',
        type: 'MSP',
        mspId,
        role: 'MSP_TECHNICIAN',
      },
      organizations: [clientOption],
    });

    const { result } = renderHook(() => useTicketsClientFilter(clientAId), {
      wrapper: createWrapper(),
    });

    expect(organizationsApi.getOrganization).not.toHaveBeenCalled();
    expect(result.current.isMspTechnician).toBe(true);
    expect(result.current.technicianClientOptions).toEqual([clientOption]);
    expect(result.current.selectedOrganization?.id).toBe(clientAId);
    expect(result.current.selectedOrganization?.status).toBeNull();
  });

  it('para MSP_ADMIN resuelve el cliente y su estado desde /api/organizations/:id cuando hay organizationId', async () => {
    const orgDetail: OrganizationResponse = {
      id: clientAId,
      name: 'Acme Corp',
      slug: 'acme-corp',
      type: 'CLIENT',
      status: 'SUSPENDED',
      mspId,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    vi.mocked(organizationsApi.getOrganization).mockResolvedValue(orgDetail);

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      user,
      activeOrganization: {
        id: mspId,
        name: 'Nexo MSP',
        slug: 'nexo-msp',
        type: 'MSP',
        mspId,
        role: 'MSP_ADMIN',
      },
      organizations: [],
    });

    const { result } = renderHook(() => useTicketsClientFilter(clientAId), {
      wrapper: createWrapper(),
    });

    await waitFor(() =>
      expect(result.current.selectedOrganization?.status).toBe('SUSPENDED'),
    );
    expect(organizationsApi.getOrganization).toHaveBeenCalledWith(
      clientAId,
      expect.any(AbortSignal),
    );
  });
});
