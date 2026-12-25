import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiError } from '@/api/error-normalizer';
import type {
  AuditLogListResponse,
  OrganizationOption,
  OrganizationResponse,
  UserSummary,
} from '@/api/generated';
import { useAuthStore } from '@/stores/auth.store';
import { auditApi } from '../api/audit-api';
import { organizationsApi } from '@/features/organizations/api/organizations-api';
import { useAuditLogsList } from './use-audit-logs';
import { useAuditOrganizationFilter } from './use-audit-organization-filter';

vi.mock('../api/audit-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/audit-api')>();
  return {
    ...actual,
    auditApi: {
      listAuditLogs: vi.fn(),
      getAuditLog: vi.fn(),
    },
  };
});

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
        listOrganizations: vi.fn(),
        getOrganization: vi.fn(),
      },
    };
  },
);

const MSP_ID = '11111111-1111-4111-8111-111111111111';
const CLIENT_ID = '22222222-2222-4222-8222-222222222222';
const DELETED_CLIENT_ID = '33333333-3333-4333-8333-333333333333';

const user: UserSummary = {
  id: '99999999-9999-4999-8999-999999999999',
  email: 'admin@nexoit.local',
  fullName: 'Admin',
  platformRole: null,
};

const mspAdmin: OrganizationOption = {
  id: MSP_ID,
  name: 'Nexo MSP',
  slug: 'nexo-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const clientAdmin: OrganizationOption = {
  id: CLIENT_ID,
  name: 'Acme Corp',
  slug: 'acme-corp',
  type: 'CLIENT',
  mspId: MSP_ID,
  role: 'CLIENT_ADMIN',
};

const clientOrg: OrganizationResponse = {
  id: CLIENT_ID,
  name: 'Acme Corp',
  slug: 'acme-corp',
  type: 'CLIENT',
  status: 'ACTIVE',
  mspId: MSP_ID,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
};

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function makeListResponse(
  overrides?: Partial<AuditLogListResponse>,
): AuditLogListResponse {
  return {
    items: [],
    meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    ...overrides,
  };
}

function notFoundError(): ApiError {
  return {
    status: 404,
    message: 'No encontrado',
    messages: ['No encontrado'],
    isNetworkError: false,
    isTimeout: false,
    isAborted: false,
  };
}

describe('useAuditLogsList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt',
      user,
      activeOrganization: mspAdmin,
      organizations: [mspAdmin],
    });
  });

  it('consulta /audit-logs con AbortSignal y params normalizados', async () => {
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(makeListResponse());

    const { result } = renderHook(
      () =>
        useAuditLogsList({
          page: 1,
          limit: 20,
          organizationId: CLIENT_ID,
          action: 'ticket.created',
        }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(auditApi.listAuditLogs).toHaveBeenCalledWith(
      {
        page: 1,
        limit: 20,
        organizationId: CLIENT_ID,
        action: 'ticket.created',
      },
      expect.any(AbortSignal),
    );
  });
});

describe('useAuditOrganizationFilter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('en sesión CLIENT ignora organizationId de URL y no lo expone para consulta', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt',
      user,
      activeOrganization: clientAdmin,
      organizations: [clientAdmin],
    });

    const { result } = renderHook(() => useAuditOrganizationFilter(CLIENT_ID), {
      wrapper: createWrapper(),
    });

    expect(result.current.isMspSession).toBe(false);
    expect(result.current.canSelectOrganization).toBe(false);
    expect(result.current.selectedOrganizationIdForQuery).toBeUndefined();
    expect(result.current.shouldClearOrganizationParam).toBe(false);
    expect(organizationsApi.getOrganization).not.toHaveBeenCalled();
  });

  it('marca UUID inválido para limpiar y mostrar aviso', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt',
      user,
      activeOrganization: mspAdmin,
      organizations: [mspAdmin],
    });

    const { result } = renderHook(
      () => useAuditOrganizationFilter('no-es-uuid'),
      { wrapper: createWrapper() },
    );

    expect(result.current.isRequestedOrganizationIdInvalid).toBe(true);
    expect(result.current.shouldClearOrganizationParam).toBe(true);
    expect(result.current.shouldShowInvalidOrganizationNotice).toBe(true);
  });

  it('tolera organización eliminada lógicamente: detalle 404 pero listado 200 mantiene filtro', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt',
      user,
      activeOrganization: mspAdmin,
      organizations: [mspAdmin],
    });

    vi.mocked(organizationsApi.getOrganization).mockRejectedValue(
      notFoundError(),
    );
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(
      makeListResponse({
        items: [
          {
            id: 'log-1',
            organizationId: DELETED_CLIENT_ID,
            organization: {
              id: DELETED_CLIENT_ID,
              name: 'Cliente Eliminado',
              slug: 'cliente-eliminado',
              type: 'CLIENT',
              status: 'ACTIVE',
              isDeleted: true,
            },
            actorUserId: null,
            actor: null,
            action: 'ticket.created',
            entityType: 'Ticket',
            entityId: 't1',
            metadata: null,
            ipAddress: null,
            userAgent: null,
            createdAt: '2026-12-10T10:00:00.000Z',
          },
        ],
        meta: { page: 1, limit: 1, total: 1, totalPages: 1 },
      }),
    );

    const { result } = renderHook(
      () => useAuditOrganizationFilter(DELETED_CLIENT_ID),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.isResolving).toBe(false));

    expect(result.current.shouldClearOrganizationParam).toBe(false);
    expect(result.current.selectedOrganizationIdForQuery).toBe(
      DELETED_CLIENT_ID,
    );
    expect(result.current.selectedOrganization?.name).toBe('Cliente Eliminado');
    expect(result.current.selectedOrganization?.isDeleted).toBe(true);
  });

  it('si /audit-logs responde 404 para organizationId válido, pide limpiar filtro', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt',
      user,
      activeOrganization: mspAdmin,
      organizations: [mspAdmin],
    });

    vi.mocked(organizationsApi.getOrganization).mockResolvedValue(clientOrg);
    vi.mocked(auditApi.listAuditLogs).mockRejectedValue(notFoundError());

    const { result } = renderHook(() => useAuditOrganizationFilter(CLIENT_ID), {
      wrapper: createWrapper(),
    });

    await waitFor(() =>
      expect(result.current.shouldClearOrganizationParam).toBe(true),
    );
    expect(result.current.shouldShowOutOfScopeOrganizationNotice).toBe(true);
  });
});
