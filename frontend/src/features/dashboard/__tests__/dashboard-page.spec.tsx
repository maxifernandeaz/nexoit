import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiError } from '@/api/error-normalizer';
import type {
  DashboardResponse,
  OrganizationOption,
  OrganizationResponse,
  UserSummary,
} from '@/api/generated';
import { organizationsApi } from '@/features/organizations/api/organizations-api';
import { useAuthStore } from '@/stores/auth.store';
import { dashboardApi } from '../api/dashboard-api';
import { DashboardPage } from '../pages/dashboard-page';

vi.mock('../api/dashboard-api', () => ({
  dashboardApi: {
    getDashboardSummary: vi.fn(),
  },
}));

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
const OTHER_CLIENT_ID = '33333333-3333-4333-8333-333333333333';

const baseUser: UserSummary = {
  id: '99999999-9999-4999-8999-999999999999',
  email: 'user@nexoit.local',
  fullName: 'Usuario Prueba',
  platformRole: null,
};

const MSP_AGGREGATED_DATA: DashboardResponse = {
  scope: 'MSP',
  organizationId: null,
  generatedAt: '2026-12-15T12:00:00.000Z',
  organizations: {
    total: 5,
    active: 4,
    suspended: 1,
  },
  assets: {
    total: 27,
    unassigned: 6,
    byStatus: {
      ACTIVE: 18,
      IN_STOCK: 4,
      IN_MAINTENANCE: 2,
      RETIRED: 3,
    },
    byCategory: {
      WORKSTATION: 8,
      LAPTOP: 10,
      SERVER: 2,
      NETWORK: 3,
      PRINTER: 1,
      PERIPHERAL: 2,
      MOBILE: 1,
      OTHER: 0,
    },
  },
  tickets: {
    total: 26,
    open: 8,
    unassigned: 3,
    byStatus: {
      OPEN: 4,
      IN_PROGRESS: 3,
      WAITING_CLIENT: 1,
      RESOLVED: 6,
      CLOSED: 12,
    },
    byPriority: {
      LOW: 2,
      MEDIUM: 3,
      HIGH: 2,
      URGENT: 1,
    },
  },
  maintenance: {
    total: 17,
    overdue: 2,
    upcoming7d: 3,
    unassigned: 1,
    byStatus: {
      SCHEDULED: 5,
      IN_PROGRESS: 2,
      COMPLETED: 9,
      CANCELLED: 1,
    },
    byPriority: {
      LOW: 1,
      MEDIUM: 3,
      HIGH: 2,
      URGENT: 1,
    },
  },
};

const CLIENT_DATA: DashboardResponse = {
  ...MSP_AGGREGATED_DATA,
  scope: 'CLIENT',
  organizationId: CLIENT_ID,
  organizations: null,
};

function LocationDisplay() {
  const location = useLocation();
  return (
    <span data-testid="location-display">
      {location.pathname}
      {location.search}
    </span>
  );
}

function renderDashboard(initialUrl = '/dashboard') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialUrl]}>
        <Routes>
          <Route
            path="/dashboard"
            element={
              <>
                <LocationDisplay />
                <DashboardPage />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue({
      items: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
  });

  it('en sesión MSP_ADMIN muestra 4 KPIs, los 4 bloques y enlaces a /organizations', async () => {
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
      user: baseUser,
      activeOrganization: mspAdmin,
      organizations: [mspAdmin],
    });

    vi.mocked(dashboardApi.getDashboardSummary).mockResolvedValueOnce(
      MSP_AGGREGATED_DATA,
    );
    vi.mocked(organizationsApi.listOrganizations).mockResolvedValue({
      items: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });

    renderDashboard();

    expect(
      await screen.findByText('Organizaciones cliente'),
    ).toBeInTheDocument();
    expect(screen.getByText('Clientes')).toBeInTheDocument();
    expect(screen.getByText('Tickets de soporte')).toBeInTheDocument();
    expect(screen.getByText('Mantenimiento preventivo')).toBeInTheDocument();
    expect(screen.getByText('Inventario de activos')).toBeInTheDocument();

    const orgLinks = screen
      .getAllByRole('link')
      .filter((link) =>
        link.getAttribute('href')?.startsWith('/organizations'),
      );
    expect(orgLinks.length).toBeGreaterThan(0);

    expect(dashboardApi.getDashboardSummary).toHaveBeenCalledWith(
      undefined,
      expect.any(AbortSignal),
    );
  });

  it('en MSP_TECHNICIAN usa authStore.organizations sin llamar a /api/organizations y oculta enlaces a /organizations', async () => {
    const user = userEvent.setup();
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
      user: baseUser,
      activeOrganization: mspTech,
      organizations: [mspTech, clientOpt],
    });

    vi.mocked(dashboardApi.getDashboardSummary)
      .mockResolvedValueOnce(MSP_AGGREGATED_DATA)
      .mockResolvedValueOnce(CLIENT_DATA);

    renderDashboard();

    expect(
      await screen.findByText('Organizaciones cliente'),
    ).toBeInTheDocument();

    const orgLinks = screen
      .getAllByRole('link')
      .filter((link) =>
        link.getAttribute('href')?.startsWith('/organizations'),
      );
    expect(orgLinks).toHaveLength(0);

    expect(organizationsApi.listOrganizations).not.toHaveBeenCalled();
    expect(organizationsApi.getOrganization).not.toHaveBeenCalled();

    const select = screen.getByLabelText('Filtrar por empresa cliente');
    await user.selectOptions(select, CLIENT_ID);

    await waitFor(() =>
      expect(screen.getByTestId('location-display')).toHaveTextContent(
        `/dashboard?organizationId=${CLIENT_ID}`,
      ),
    );
    await waitFor(() =>
      expect(dashboardApi.getDashboardSummary).toHaveBeenCalledWith(
        { organizationId: CLIENT_ID },
        expect.any(AbortSignal),
      ),
    );
  });

  it('en sesión CLIENT_USER ignora ?organizationId=, oculta selector y muestra nota de tickets solicitados', async () => {
    const clientUserOrg: OrganizationOption = {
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
      user: baseUser,
      activeOrganization: clientUserOrg,
      organizations: [clientUserOrg],
    });

    vi.mocked(dashboardApi.getDashboardSummary).mockResolvedValueOnce(
      CLIENT_DATA,
    );

    renderDashboard(`/dashboard?organizationId=${OTHER_CLIENT_ID}`);

    expect(await screen.findByText('Activos totales')).toBeInTheDocument();
    expect(screen.getByText('Activos sin asignar')).toBeInTheDocument();
    expect(
      screen.queryByText('Organizaciones cliente'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText('Filtrar por empresa cliente'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Los contadores reflejan únicamente tus tickets solicitados.',
      ),
    ).toBeInTheDocument();

    expect(dashboardApi.getDashboardSummary).toHaveBeenCalledWith(
      undefined,
      expect.any(AbortSignal),
    );
  });

  it('muestra aviso cuando la organización cliente filtrada está SUSPENDED', async () => {
    const mspAdmin: OrganizationOption = {
      id: MSP_ID,
      name: 'Nexo MSP',
      slug: 'nexo-msp',
      type: 'MSP',
      mspId: null,
      role: 'MSP_ADMIN',
    };

    const suspendedOrg: OrganizationResponse = {
      id: CLIENT_ID,
      name: 'Acme Suspendida',
      slug: 'acme-suspendida',
      type: 'CLIENT',
      status: 'SUSPENDED',
      mspId: MSP_ID,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    };

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt',
      user: baseUser,
      activeOrganization: mspAdmin,
      organizations: [mspAdmin],
    });

    vi.mocked(organizationsApi.getOrganization).mockResolvedValueOnce(
      suspendedOrg,
    );
    vi.mocked(dashboardApi.getDashboardSummary).mockResolvedValueOnce(
      CLIENT_DATA,
    );

    renderDashboard(`/dashboard?organizationId=${CLIENT_ID}`);

    expect(
      await screen.findByText('Organización cliente suspendida'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Acme Suspendida se encuentra suspendida/i),
    ).toBeInTheDocument();
  });

  it('limpia ?organizationId= ante 404 en dashboard y vuelve a la vista agregada MSP', async () => {
    const mspTech: OrganizationOption = {
      id: MSP_ID,
      name: 'Nexo MSP',
      slug: 'nexo-msp',
      type: 'MSP',
      mspId: null,
      role: 'MSP_TECHNICIAN',
    };

    useAuthStore.setState({
      status: 'authenticated',
      isTransitioningContext: false,
      accessToken: 'jwt',
      user: baseUser,
      activeOrganization: mspTech,
      organizations: [mspTech],
    });

    const notFoundError: ApiError = {
      status: 404,
      message: 'Organización no encontrada',
      messages: ['Organización no encontrada'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    };

    vi.mocked(dashboardApi.getDashboardSummary)
      .mockRejectedValueOnce(notFoundError)
      .mockResolvedValueOnce(MSP_AGGREGATED_DATA);

    renderDashboard(`/dashboard?organizationId=${OTHER_CLIENT_ID}`);

    await waitFor(() =>
      expect(screen.getByTestId('location-display').textContent).toBe(
        '/dashboard',
      ),
    );
    expect(
      await screen.findByText('Organizaciones cliente'),
    ).toBeInTheDocument();
  });

  it('muestra Alert con botón Reintentar ante error 5xx y recupera al reintentar', async () => {
    const user = userEvent.setup();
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
      user: baseUser,
      activeOrganization: mspAdmin,
      organizations: [mspAdmin],
    });

    const serverError: ApiError = {
      status: 500,
      message: 'Error interno del servidor',
      messages: ['Error interno del servidor'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    };

    vi.mocked(dashboardApi.getDashboardSummary)
      .mockRejectedValueOnce(serverError)
      .mockResolvedValueOnce(MSP_AGGREGATED_DATA);

    renderDashboard();

    expect(
      await screen.findByText('No pudimos cargar el resumen del dashboard'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(
      await screen.findByText('Organizaciones cliente'),
    ).toBeInTheDocument();
  });
});
