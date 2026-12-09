import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OrganizationOption, UserSummary } from '@/api/generated';
import { createAppQueryClient } from '@/lib/query-client';
import { useAuthStore } from '@/stores/auth.store';
import { useAssetsTargetOrganization } from './use-assets-target-organization';

const clientOrgId = '11111111-1111-4111-8111-111111111111';

const clientUser: UserSummary = {
  id: 'user-client',
  email: 'admin@cliente.local',
  fullName: 'Admin Cliente',
  platformRole: null,
};

const mspUser: UserSummary = {
  id: 'user-msp',
  email: 'admin@nexoit.local',
  fullName: 'Admin NexoIT',
  platformRole: null,
};

const clientOrg: OrganizationOption = {
  id: clientOrgId,
  name: 'Cliente Uno',
  slug: 'cliente-uno',
  type: 'CLIENT',
  mspId: 'msp-1',
  role: 'CLIENT_ADMIN',
};

const mspOrg: OrganizationOption = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'MSP NexoIT',
  slug: 'msp-nexoit',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

describe('useAssetsTargetOrganization', () => {
  let queryClient: ReturnType<typeof createAppQueryClient>;

  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  }

  afterEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
    useAuthStore.setState({
      status: 'unknown',
      sessionEpoch: 0,
      accessToken: null,
      expiresIn: null,
      user: null,
      activeOrganization: null,
      organizations: [],
      isTransitioningContext: false,
    });
  });

  function setup() {
    queryClient = createAppQueryClient();
  }

  it('una sesión CLIENT no expone un estado verificado (status null, nunca ACTIVE)', () => {
    setup();
    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 1,
      accessToken: 'token-1',
      expiresIn: 900,
      user: clientUser,
      activeOrganization: clientOrg,
      organizations: [clientOrg],
      isTransitioningContext: false,
    });

    const { result } = renderHook(
      () => useAssetsTargetOrganization(null),
      { wrapper },
    );

    expect(result.current.organization?.id).toBe(clientOrgId);
    expect(result.current.organization?.type).toBe('CLIENT');
    expect(result.current.organization?.status).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isEmpty).toBe(false);
  });

  it('durante una transición autenticada devuelve un estado transitorio no resuelto', () => {
    setup();
    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 1,
      accessToken: 'token-1',
      expiresIn: 900,
      user: mspUser,
      activeOrganization: mspOrg,
      organizations: [mspOrg],
      isTransitioningContext: true,
    });

    const { result } = renderHook(
      () => useAssetsTargetOrganization(clientOrgId),
      { wrapper },
    );

    expect(result.current.organization).toBeNull();
    expect(result.current.isLoading).toBe(true);
    expect(result.current.isEmpty).toBe(false);
  });

  it('sesión no autenticada no queda atrapada en carga', () => {
    setup();
    useAuthStore.setState({
      status: 'unauthenticated',
      sessionEpoch: 1,
      accessToken: null,
      expiresIn: null,
      user: null,
      activeOrganization: null,
      organizations: [],
      isTransitioningContext: false,
    });

    const { result } = renderHook(
      () => useAssetsTargetOrganization(null),
      { wrapper },
    );

    expect(result.current.organization).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isEmpty).toBe(true);
  });

  it('logout en curso (no autenticado durante una transición) no queda en carga', () => {
    setup();
    useAuthStore.setState({
      status: 'unauthenticated',
      sessionEpoch: 2,
      accessToken: null,
      expiresIn: null,
      user: null,
      activeOrganization: null,
      organizations: [],
      isTransitioningContext: true,
    });

    const { result } = renderHook(
      () => useAssetsTargetOrganization(null),
      { wrapper },
    );

    expect(result.current.organization).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isEmpty).toBe(true);
  });
});
