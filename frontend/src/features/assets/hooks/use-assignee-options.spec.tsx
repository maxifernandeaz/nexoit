import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  OrganizationOption,
  UserListResponse,
  UserSummary,
} from '@/api/generated';
import { createAppQueryClient } from '@/lib/query-client';
import { useAuthStore } from '@/stores/auth.store';
import { usersApi } from '@/features/users/api/users-api';
import {
  ASSIGNEE_OPTIONS_PAGE_SIZE,
  ASSIGNEE_SEARCH_MAX_LENGTH,
  useAssigneeOptions,
} from './use-assignee-options';

const clientOrgId = '11111111-1111-4111-8111-111111111111';

const user: UserSummary = {
  id: 'user-msp',
  email: 'admin@nexoit.local',
  fullName: 'Admin NexoIT',
  platformRole: null,
};

const mspOrg: OrganizationOption = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'MSP NexoIT',
  slug: 'msp-nexoit',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const emptyList: UserListResponse = {
  items: [],
  meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
};

describe('useAssigneeOptions', () => {
  let queryClient: ReturnType<typeof createAppQueryClient>;

  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  }

  beforeEach(() => {
    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 1,
      accessToken: 'token-1',
      expiresIn: 900,
      user,
      activeOrganization: mspOrg,
      organizations: [mspOrg],
      isTransitioningContext: false,
    });
    queryClient = createAppQueryClient();
  });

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

  it('consulta miembros activos de la empresa cliente con paginación y search recortado', async () => {
    const listSpy = vi
      .spyOn(usersApi, 'listUsers')
      .mockResolvedValue(emptyList);

    renderHook(
      () =>
        useAssigneeOptions({
          organizationId: clientOrgId,
          page: 2,
          search: '  ana  ',
        }),
      { wrapper },
    );

    await vi.waitFor(() => expect(listSpy).toHaveBeenCalledTimes(1));
    expect(listSpy).toHaveBeenCalledWith(
      {
        organizationId: clientOrgId,
        page: 2,
        limit: ASSIGNEE_OPTIONS_PAGE_SIZE,
        isActive: true,
        search: 'ana',
      },
      expect.any(AbortSignal),
    );
  });

  it('recorta el search al máximo permitido y lo omite cuando está vacío', async () => {
    const listSpy = vi
      .spyOn(usersApi, 'listUsers')
      .mockResolvedValue(emptyList);

    renderHook(
      () =>
        useAssigneeOptions({
          organizationId: clientOrgId,
          page: 1,
          search: `   ${'x'.repeat(ASSIGNEE_SEARCH_MAX_LENGTH + 20)}   `,
        }),
      { wrapper },
    );

    await vi.waitFor(() => expect(listSpy).toHaveBeenCalledTimes(1));
    const [firstCall] = listSpy.mock.calls;
    expect(firstCall?.[0].search).toHaveLength(ASSIGNEE_SEARCH_MAX_LENGTH);

    listSpy.mockClear();

    renderHook(
      () =>
        useAssigneeOptions({
          organizationId: clientOrgId,
          page: 1,
          search: '   ',
        }),
      { wrapper },
    );

    await vi.waitFor(() => expect(listSpy).toHaveBeenCalledTimes(1));
    const [secondCall] = listSpy.mock.calls;
    expect(secondCall?.[0]).not.toHaveProperty('search');
  });

  it('no consulta sin organización objetivo', async () => {
    const listSpy = vi
      .spyOn(usersApi, 'listUsers')
      .mockResolvedValue(emptyList);

    const { result } = renderHook(
      () => useAssigneeOptions({ organizationId: null, page: 1 }),
      { wrapper },
    );

    await Promise.resolve();
    expect(listSpy).not.toHaveBeenCalled();
    expect(result.current.fetchStatus).toBe('idle');
  });

  it('no consulta cuando el picker está deshabilitado', async () => {
    const listSpy = vi
      .spyOn(usersApi, 'listUsers')
      .mockResolvedValue(emptyList);

    const { result } = renderHook(
      () => useAssigneeOptions({ organizationId: clientOrgId, page: 1 }, false),
      { wrapper },
    );

    await Promise.resolve();
    expect(listSpy).not.toHaveBeenCalled();
    expect(result.current.fetchStatus).toBe('idle');
  });
});
