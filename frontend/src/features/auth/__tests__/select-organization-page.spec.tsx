import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiError } from '@/api/error-normalizer';
import type { OrganizationOption, SessionResponse } from '@/api/generated';
import { publishAuthEvent } from '@/api/session-coordinator';
import { authApi } from '@/features/auth/api/auth-api';
import { SelectOrganizationPage } from '@/features/auth/pages/select-organization-page';
import { useAuthStore } from '@/stores/auth.store';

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

const mockedAuthApi = vi.mocked(authApi);
const mockedPublishAuthEvent = vi.mocked(publishAuthEvent);

const ORG_MSP: OrganizationOption = {
  id: 'org-msp',
  name: 'Nexo MSP Central',
  slug: 'nexo-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const ORG_CLIENT: OrganizationOption = {
  id: 'org-client',
  name: 'Acme Industrias',
  slug: 'acme-ind',
  type: 'CLIENT',
  mspId: 'org-msp',
  role: 'CLIENT_USER',
};

function LocationDisplay({ testId }: { testId: string }) {
  const location = useLocation();
  return <div data-testid={testId}>{`${location.pathname}${location.search}`}</div>;
}

function renderSelectOrgPage(initialEntry = '/select-organization') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route
            path="/select-organization"
            element={<SelectOrganizationPage />}
          />
          <Route
            path="/dashboard"
            element={<LocationDisplay testId="dashboard-dest" />}
          />
          <Route
            path="/tickets"
            element={<LocationDisplay testId="tickets-dest" />}
          />
          <Route
            path="/login"
            element={<LocationDisplay testId="login-dest" />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('SelectOrganizationPage', () => {
  beforeEach(() => {
    useAuthStore.setState({
      status: 'pending_organization',
      sessionEpoch: 1,
      accessToken: null,
      expiresIn: null,
      user: {
        id: 'user-1',
        email: 'ana@nexomsp.local',
        fullName: 'Ana Pérez',
        platformRole: null,
      },
      activeOrganization: null,
      organizations: [ORG_MSP, ORG_CLIENT],
      isTransitioningContext: false,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('muestra identidad del usuario, organizaciones con ScopeBadge, slug, rol legible y filtro local', async () => {
    const user = userEvent.setup();
    renderSelectOrgPage();

    expect(screen.getByText('Ana Pérez')).toBeInTheDocument();
    expect(screen.getByText('(ana@nexomsp.local)')).toBeInTheDocument();

    expect(screen.getByText('Nexo MSP Central')).toBeInTheDocument();
    expect(screen.getByText('nexo-msp')).toBeInTheDocument();
    expect(screen.getByText('MSP')).toBeInTheDocument();
    expect(screen.getByText('Administrador MSP')).toBeInTheDocument();

    expect(screen.getByText('Acme Industrias')).toBeInTheDocument();
    expect(screen.getByText('acme-ind')).toBeInTheDocument();
    expect(screen.getByText('Cliente')).toBeInTheDocument();
    expect(screen.getByText('Usuario Cliente')).toBeInTheDocument();

    const searchInput = screen.getByLabelText('Buscar organización');
    await user.type(searchInput, 'acme');

    expect(screen.queryByText('Nexo MSP Central')).not.toBeInTheDocument();
    expect(screen.getByText('Acme Industrias')).toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, 'inexistente');

    expect(
      screen.getByText(/No encontramos organizaciones que coincidan/i),
    ).toBeInTheDocument();
  });

  it('selecciona organización y navega a redirect permitido o a /dashboard por RBAC', async () => {
    const user = userEvent.setup();
    const activeClientSession: SessionResponse = {
      accessToken: 'jwt-client',
      expiresIn: 900,
      tokenType: 'Bearer',
      user: {
        id: 'user-1',
        email: 'ana@nexomsp.local',
        fullName: 'Ana Pérez',
        platformRole: null,
      },
      activeOrganization: ORG_CLIENT,
      organizations: [ORG_MSP, ORG_CLIENT],
      requiresOrganizationSelection: false,
    };

    mockedAuthApi.selectOrganization.mockResolvedValueOnce(activeClientSession);

    // CLIENT_USER no tiene permiso en /organizations → debe ir a /dashboard
    renderSelectOrgPage('/select-organization?redirect=%2Forganizations');

    await user.click(
      screen.getByRole('button', { name: /Acme Industrias/i }),
    );

    const dest = await screen.findByTestId('dashboard-dest');
    expect(dest).toHaveTextContent('/dashboard');
    expect(mockedAuthApi.selectOrganization).toHaveBeenCalledWith('org-client');
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(mockedPublishAuthEvent).toHaveBeenCalledWith({
      type: 'SESSION_ESTABLISHED',
      userId: 'user-1',
      activeOrganizationId: 'org-client',
      requiresOrganizationSelection: false,
    });
  });

  it('maneja 404 refrescando la lista mediante getOrganizations', async () => {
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

    renderSelectOrgPage();

    await user.click(
      screen.getByRole('button', { name: /Acme Industrias/i }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Organización no encontrada',
    );

    await waitFor(() => {
      expect(mockedAuthApi.getOrganizations).toHaveBeenCalledTimes(1);
    });

    expect(screen.queryByText('Acme Industrias')).not.toBeInTheDocument();
    expect(screen.getByText('Nexo MSP Central')).toBeInTheDocument();
  });

  it('limpia sesión y redirige a /login ante 401', async () => {
    const user = userEvent.setup();
    const error401: ApiError = {
      status: 401,
      message: 'Sesión inválida o expirada',
      messages: ['Sesión inválida o expirada'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    };

    mockedAuthApi.selectOrganization.mockRejectedValueOnce(error401);

    renderSelectOrgPage();

    await user.click(
      screen.getByRole('button', { name: /Nexo MSP Central/i }),
    );

    const loginDest = await screen.findByTestId('login-dest');
    expect(loginDest).toHaveTextContent('/login');
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(mockedPublishAuthEvent).toHaveBeenCalledWith({
      type: 'SESSION_INVALIDATED',
    });
  });

  it('muestra error inline ante fallo de red o 5xx manteniendo la lista', async () => {
    const user = userEvent.setup();
    const error500: ApiError = {
      status: 500,
      message: 'Error interno del servidor',
      messages: ['Error interno del servidor'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    };

    mockedAuthApi.selectOrganization.mockRejectedValueOnce(error500);

    renderSelectOrgPage();

    await user.click(
      screen.getByRole('button', { name: /Nexo MSP Central/i }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Error interno del servidor',
    );
    expect(screen.getByText('Nexo MSP Central')).toBeInTheDocument();
    expect(screen.getByText('Acme Industrias')).toBeInTheDocument();
  });

  it('cierra sesión limpiando estado local y redirigiendo a /login incluso si logout falla', async () => {
    const user = userEvent.setup();
    mockedAuthApi.logout.mockRejectedValueOnce({
      status: 500,
      message: 'Error de red',
      messages: ['Error de red'],
      isNetworkError: true,
      isTimeout: false,
      isAborted: false,
    } satisfies ApiError);

    renderSelectOrgPage();

    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }));

    const loginDest = await screen.findByTestId('login-dest');
    expect(loginDest).toHaveTextContent('/login');
    expect(mockedAuthApi.logout).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(mockedPublishAuthEvent).toHaveBeenCalledWith({ type: 'LOGOUT' });
  });
});
