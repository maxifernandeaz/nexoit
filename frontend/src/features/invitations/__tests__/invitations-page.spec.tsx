import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiError } from '@/api/error-normalizer';
import type {
  InvitationListResponse,
  InvitationResponse,
  OrganizationListResponse,
  OrganizationOption,
  OrganizationResponse,
  UserSummary,
} from '@/api/generated';
import { useAuthStore } from '@/stores/auth.store';
import { organizationsApi } from '@/features/organizations/api/organizations-api';
import { InvitationsPage } from '../pages/invitations-page';
import { invitationsApi } from '../api/invitations-api';

const toastSpies = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: toastSpies,
}));

vi.mock('../api/invitations-api', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../api/invitations-api')>();
  return {
    ...actual,
    invitationsApi: {
      listInvitations: vi.fn(),
      createInvitation: vi.fn(),
      revokeInvitation: vi.fn(),
    },
  };
});

vi.mock('@/features/organizations/api/organizations-api', async (importOriginal) => {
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
});

const mockedInvitationsApi = vi.mocked(invitationsApi);
const mockedOrganizationsApi = vi.mocked(organizationsApi);

const platformUser: UserSummary = {
  id: 'u-platform-1',
  email: 'platform@nexoit.local',
  fullName: 'Platform Admin',
  platformRole: 'PLATFORM_ADMIN',
};

const mspAdminUser: UserSummary = {
  id: 'u-msp-admin-1',
  email: 'admin@nexoit.local',
  fullName: 'MSP Admin',
  platformRole: null,
};

const clientAdminUser: UserSummary = {
  id: 'u-client-admin-1',
  email: 'clientadmin@nexoit.local',
  fullName: 'Client Admin',
  platformRole: null,
};

const mspOrgId = '11111111-1111-4111-8111-111111111111';
const clientOrgId = '22222222-2222-4222-8222-222222222222';

const mspOption: OrganizationOption = {
  id: mspOrgId,
  name: 'NexoIT MSP',
  slug: 'nexoit-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const clientOption: OrganizationOption = {
  id: clientOrgId,
  name: 'Cliente ACME',
  slug: 'cliente-acme',
  type: 'CLIENT',
  mspId: mspOrgId,
  role: 'CLIENT_ADMIN',
};

const mspOrgResponse: OrganizationResponse = {
  id: mspOrgId,
  name: 'NexoIT MSP',
  slug: 'nexoit-msp',
  type: 'MSP',
  status: 'ACTIVE',
  mspId: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const clientOrgResponse: OrganizationResponse = {
  id: clientOrgId,
  name: 'Cliente ACME',
  slug: 'cliente-acme',
  type: 'CLIENT',
  status: 'ACTIVE',
  mspId: mspOrgId,
  createdAt: '2026-12-02T12:00:00.000Z',
  updatedAt: '2026-12-02T12:00:00.000Z',
};

const orgById: Record<string, OrganizationResponse> = {
  [mspOrgId]: mspOrgResponse,
  [clientOrgId]: clientOrgResponse,
};

function makeInvitation(overrides?: Partial<InvitationResponse>): InvitationResponse {
  return {
    id: 'inv-1',
    email: 'invitado@acme.com',
    organizationId: clientOrgId,
    role: 'CLIENT_USER',
    invitedById: 'u-msp-admin-1',
    expiresAt: '2026-12-15T10:00:00.000Z',
    acceptedAt: null,
    revokedAt: null,
    status: 'PENDING',
    createdAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

function makeApiError(status: number, message: string): ApiError {
  return {
    status,
    message,
    messages: [message],
    isNetworkError: false,
    isTimeout: false,
    isAborted: false,
  };
}

function makeList(items: InvitationResponse[], total = items.length): InvitationListResponse {
  return {
    items,
    meta: { page: 1, limit: 20, total, totalPages: 1 },
  };
}

function makeOrgList(items: OrganizationResponse[]): OrganizationListResponse {
  return {
    items,
    meta: { page: 1, limit: 20, total: items.length, totalPages: 1 },
  };
}

function LocationSearchDisplay() {
  const location = useLocation();
  return <output data-testid="location-search">{location.search}</output>;
}

function renderInvitationsPage(initialEntry = '/invitations') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <LocationSearchDisplay />
          <Routes>
            <Route path="/invitations" element={<InvitationsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

describe('InvitationsPage (integración)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 1,
      accessToken: 'jwt-token',
      expiresIn: 900,
      user: mspAdminUser,
      activeOrganization: mspOption,
      organizations: [mspOption],
      isTransitioningContext: false,
    });

    mockedOrganizationsApi.listOrganizations.mockResolvedValue(
      makeOrgList([mspOrgResponse, clientOrgResponse]),
    );
    mockedOrganizationsApi.getOrganization.mockImplementation((id) => {
      const org = orgById[id];
      if (!org) {
        return Promise.reject(makeApiError(404, 'Organización no encontrada'));
      }
      return Promise.resolve(org);
    });
    mockedInvitationsApi.listInvitations.mockResolvedValue(makeList([]));
  });

  it('MSP_ADMIN ve el título y puede abrir el modal de creación', async () => {
    const user = userEvent.setup();
    renderInvitationsPage();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Invitaciones' }),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(mockedInvitationsApi.listInvitations).toHaveBeenCalled();
    });

    const createButton = await screen.findByRole('button', {
      name: 'Nueva invitación',
    });
    await user.click(createButton);

    expect(
      screen.getByRole('dialog', { name: 'Nueva invitación' }),
    ).toBeInTheDocument();
  });

  it('PLATFORM_ADMIN sin MSP muestra estado vacío específico', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 1,
      accessToken: 'jwt-token',
      expiresIn: 900,
      user: platformUser,
      activeOrganization: null,
      organizations: [],
      isTransitioningContext: false,
    });

    mockedOrganizationsApi.listOrganizations.mockResolvedValue(
      makeOrgList([]),
    );

    renderInvitationsPage();

    expect(
      await screen.findByText('No hay organizaciones MSP disponibles'),
    ).toBeInTheDocument();
  });
});
