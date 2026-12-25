import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiError } from '@/api/error-normalizer';
import type { OrganizationOption, SessionResponse } from '@/api/generated';
import { publishAuthEvent } from '@/api/session-coordinator';
import { AppShellLayout } from '@/app/layouts/app-shell-layout';
import { authApi } from '@/features/auth/api/auth-api';
import { useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';

vi.mock('@/features/auth/api/auth-api', () => ({
  authApi: {
    login: vi.fn(),
    selectOrganization: vi.fn(),
    logout: vi.fn(),
    getMe: vi.fn(),
    getOrganizations: vi.fn(),
  },
}));

vi.mock('@/api/session-coordinator', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/api/session-coordinator')>();
  return {
    ...actual,
    publishAuthEvent: vi.fn(),
  };
});

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

const mockedAuthApi = vi.mocked(authApi);
const mockedPublishAuthEvent = vi.mocked(publishAuthEvent);
const mockedToastError = vi.mocked(toast.error);

const ORG_MSP: OrganizationOption = {
  id: 'org-msp',
  name: 'Nexo MSP',
  slug: 'nexo-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const ORG_CLIENT: OrganizationOption = {
  id: 'org-client',
  name: 'Acme Client',
  slug: 'acme-client',
  type: 'CLIENT',
  mspId: 'org-msp',
  role: 'CLIENT_USER',
};

const USER_TENANT = {
  id: 'user-1',
  email: 'ana@nexomsp.local',
  fullName: 'Ana Pérez',
  platformRole: null,
};

function RouteView({ label }: { label: string }) {
  const location = useLocation();
  return (
    <div data-testid="current-route">{`${label}:${location.pathname}`}</div>
  );
}

function renderWithShell(initialRoute: string) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  queryClient.setQueryData(['tickets', 'list'], [{ id: 't-1' }]);

  const utils = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <Routes>
          <Route path="/" element={<AppShellLayout />}>
            <Route path="dashboard" element={<RouteView label="dashboard" />} />
            <Route
              path="organizations"
              element={<RouteView label="organizations" />}
            />
            <Route path="tickets" element={<RouteView label="tickets" />} />
          </Route>
          <Route path="/login" element={<RouteView label="login" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return { ...utils, queryClient };
}

describe('OrgSwitcher y Logout en AppShellLayout', () => {
  beforeEach(() => {
    useUiStore.setState({
      sidebarCollapsed: false,
      mobileNavOpen: false,
      contextBanner: {
        variant: 'warning',
        title: 'Banner previo',
      },
    });
    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 1,
      accessToken: 'jwt-msp',
      expiresIn: 900,
      user: USER_TENANT,
      activeOrganization: ORG_MSP,
      organizations: [ORG_MSP, ORG_CLIENT],
      isTransitioningContext: false,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('muestra indicador no interactivo cuando hay una sola organización o en PLATFORM_ADMIN', () => {
    useAuthStore.setState({
      organizations: [ORG_MSP],
    });
    const { rerender } = renderWithShell('/tickets');

    expect(
      screen.queryByRole('button', { name: 'Cambiar organización activa' }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Contexto de organización')).toHaveTextContent(
      'Nexo MSP',
    );

    useAuthStore.setState({
      user: {
        id: 'platform-1',
        email: 'admin@nexoit.local',
        fullName: 'Platform Admin',
        platformRole: 'PLATFORM_ADMIN',
      },
      activeOrganization: null,
      organizations: [ORG_MSP, ORG_CLIENT],
    });

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/organizations']}>
          <Routes>
            <Route path="/" element={<AppShellLayout />}>
              <Route
                path="organizations"
                element={<RouteView label="organizations" />}
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      screen.queryByRole('button', { name: 'Cambiar organización activa' }),
    ).not.toBeInTheDocument();
  });

  it('cambia de organización, purga caché y permanece en /tickets si el nuevo rol mantiene permiso read', async () => {
    const user = userEvent.setup();
    const nextSession: SessionResponse = {
      accessToken: 'jwt-client',
      expiresIn: 900,
      tokenType: 'Bearer',
      user: USER_TENANT,
      activeOrganization: ORG_CLIENT,
      organizations: [ORG_MSP, ORG_CLIENT],
      requiresOrganizationSelection: false,
    };
    mockedAuthApi.selectOrganization.mockResolvedValueOnce(nextSession);

    const { queryClient } = renderWithShell('/tickets');
    expect(queryClient.getQueryData(['tickets', 'list'])).toBeDefined();

    await user.click(
      screen.getByRole('button', { name: 'Cambiar organización activa' }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /Acme Client/i }),
    );

    await waitFor(() => {
      expect(mockedAuthApi.selectOrganization).toHaveBeenCalledWith(
        'org-client',
      );
    });

    expect(screen.getByTestId('current-route')).toHaveTextContent(
      'tickets:/tickets',
    );
    expect(useAuthStore.getState().activeOrganization?.id).toBe('org-client');
    expect(useUiStore.getState().contextBanner).toBeNull();
    expect(queryClient.getQueryData(['tickets', 'list'])).toBeUndefined();
    expect(mockedPublishAuthEvent).toHaveBeenCalledWith({
      type: 'ORGANIZATION_CHANGED',
      userId: 'user-1',
      organizationId: 'org-client',
    });
  });

  it('redirige a /dashboard cuando la ruta actual deja de estar permitida tras cambiar de organización', async () => {
    const user = userEvent.setup();
    const nextSession: SessionResponse = {
      accessToken: 'jwt-client',
      expiresIn: 900,
      tokenType: 'Bearer',
      user: USER_TENANT,
      activeOrganization: ORG_CLIENT,
      organizations: [ORG_MSP, ORG_CLIENT],
      requiresOrganizationSelection: false,
    };
    mockedAuthApi.selectOrganization.mockResolvedValueOnce(nextSession);

    renderWithShell('/organizations');

    await user.click(
      screen.getByRole('button', { name: 'Cambiar organización activa' }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /Acme Client/i }),
    );

    await waitFor(() => {
      expect(screen.getByTestId('current-route')).toHaveTextContent(
        'dashboard:/dashboard',
      );
    });
  });

  it('ante 404 muestra toast.error, refresca organizaciones y conserva la sesión actual', async () => {
    const user = userEvent.setup();
    const error404: ApiError = {
      status: 404,
      message: 'Organización no encontrada',
      messages: ['Organización no encontrada'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    };
    mockedAuthApi.selectOrganization.mockRejectedValueOnce(error404);
    mockedAuthApi.getOrganizations.mockResolvedValueOnce({
      organizations: [ORG_MSP],
    });

    renderWithShell('/tickets');

    await user.click(
      screen.getByRole('button', { name: 'Cambiar organización activa' }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: /Acme Client/i }),
    );

    await waitFor(() => {
      expect(mockedToastError).toHaveBeenCalledWith(
        'Organización no encontrada',
      );
    });
    expect(mockedAuthApi.getOrganizations).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().activeOrganization?.id).toBe('org-msp');
    expect(useAuthStore.getState().organizations).toEqual([ORG_MSP]);
  });

  it('ejecuta Cerrar sesión desde el menú de usuario limpiando caché y redirigiendo a /login', async () => {
    const user = userEvent.setup();
    mockedAuthApi.logout.mockResolvedValueOnce();

    const { queryClient } = renderWithShell('/tickets');

    await user.click(screen.getByRole('button', { name: 'Menú de usuario' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Cerrar sesión' }),
    );

    await waitFor(() => {
      expect(screen.getByTestId('current-route')).toHaveTextContent(
        'login:/login',
      );
    });

    expect(mockedAuthApi.logout).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useUiStore.getState().contextBanner).toBeNull();
    expect(queryClient.getQueryData(['tickets', 'list'])).toBeUndefined();
    expect(mockedPublishAuthEvent).toHaveBeenCalledWith({ type: 'LOGOUT' });
  });
});
