import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiError } from '@/api/error-normalizer';
import type { SessionResponse } from '@/api/generated';
import { publishAuthEvent } from '@/api/session-coordinator';
import { authApi } from '@/features/auth/api/auth-api';
import { LoginPage } from '@/features/auth/pages/login-page';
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

function LocationDisplay({ testId }: { testId: string }) {
  const location = useLocation();
  const state = location.state as { autoSelectError?: string } | null;
  return (
    <div data-testid={testId}>
      <span>{`${location.pathname}${location.search}`}</span>
      {state?.autoSelectError ? <span>{state.autoSelectError}</span> : null}
    </div>
  );
}

function renderLoginPage(initialEntry = '/login') {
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
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/organizations"
            element={<LocationDisplay testId="organizations-dest" />}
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
            path="/select-organization"
            element={<LocationDisplay testId="select-org-dest" />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('LoginPage', () => {
  beforeEach(() => {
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
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('renderiza el formulario sin enlaces inexistentes y permite alternar visibilidad de contraseña', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    expect(
      screen.getByRole('heading', { name: 'Iniciar sesión' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Correo electrónico')).toBeInTheDocument();
    expect(screen.getByLabelText('Contraseña')).toHaveAttribute(
      'type',
      'password',
    );
    expect(
      screen.getByRole('button', { name: 'Ingresar' }),
    ).toBeInTheDocument();

    expect(screen.queryByText(/olvidaste/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/registrate|crear cuenta/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/recordarme/i)).not.toBeInTheDocument();

    const toggleButton = screen.getByRole('button', {
      name: 'Mostrar contraseña',
    });
    expect(toggleButton).toHaveAttribute('aria-pressed', 'false');

    await user.click(toggleButton);

    expect(screen.getByLabelText('Contraseña')).toHaveAttribute('type', 'text');
    expect(
      screen.getByRole('button', { name: 'Ocultar contraseña' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('valida campos vacíos, normaliza email y preserva espacios en password sin recortar', async () => {
    const user = userEvent.setup();
    const platformSession: SessionResponse = {
      accessToken: 'jwt-platform',
      expiresIn: 900,
      tokenType: 'Bearer',
      user: {
        id: 'user-1',
        email: 'admin@nexoit.local',
        fullName: 'Admin Plataforma',
        platformRole: 'PLATFORM_ADMIN',
      },
      activeOrganization: null,
      organizations: [],
      requiresOrganizationSelection: false,
    };
    mockedAuthApi.login.mockResolvedValueOnce(platformSession);

    renderLoginPage();

    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    expect(
      await screen.findByText('Ingresá tu correo electrónico'),
    ).toBeInTheDocument();
    expect(screen.getByText('Ingresá tu contraseña')).toBeInTheDocument();
    expect(screen.getByLabelText('Correo electrónico')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(mockedAuthApi.login).not.toHaveBeenCalled();

    await user.type(
      screen.getByLabelText('Correo electrónico'),
      '  Admin@NexoIT.local  ',
    );
    await user.type(screen.getByLabelText('Contraseña'), '  Secret 123  ');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    await waitFor(() => {
      expect(mockedAuthApi.login).toHaveBeenCalledWith({
        email: 'admin@nexoit.local',
        password: '  Secret 123  ',
      });
    });
  });

  it('muestra "Credenciales inválidas" ante error 401 sin fuga de información', async () => {
    const user = userEvent.setup();
    const error401: ApiError = {
      status: 401,
      message: 'Usuario inactivo',
      messages: ['Usuario inactivo'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    };
    mockedAuthApi.login.mockRejectedValueOnce(error401);

    renderLoginPage();

    await user.type(
      screen.getByLabelText('Correo electrónico'),
      'user@acme.com',
    );
    await user.type(screen.getByLabelText('Contraseña'), 'wrongpass');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Credenciales inválidas');
    expect(alert).not.toHaveTextContent('Usuario inactivo');
  });

  it('muestra alerta con Retry-After e inicia cooldown ante error 429', async () => {
    const user = userEvent.setup();
    const error429: ApiError = {
      status: 429,
      message: 'Demasiadas solicitudes',
      messages: ['Demasiadas solicitudes'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
      retryAfterSeconds: 30,
    };
    mockedAuthApi.login.mockRejectedValueOnce(error429);

    renderLoginPage();

    await user.type(
      screen.getByLabelText('Correo electrónico'),
      'user@acme.com',
    );
    await user.type(screen.getByLabelText('Contraseña'), 'pass1234');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Demasiadas solicitudes. Esperá 30 segundos antes de volver a intentar.',
    );
    expect(screen.getByRole('button', { name: 'Esperá 30s' })).toBeDisabled();
  });

  it('conserva los valores ingresados ante error de red o 5xx', async () => {
    const user = userEvent.setup();
    const networkError: ApiError = {
      status: null,
      message: 'No se pudo conectar con el servidor',
      messages: ['No se pudo conectar con el servidor'],
      isNetworkError: true,
      isTimeout: false,
      isAborted: false,
    };
    mockedAuthApi.login.mockRejectedValueOnce(networkError);

    renderLoginPage();

    const emailInput = screen.getByLabelText('Correo electrónico');
    const passwordInput = screen.getByLabelText('Contraseña');

    await user.type(emailInput, 'user@acme.com');
    await user.type(passwordInput, 'pass1234');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo conectar con el servidor',
    );
    expect(emailInput).toHaveValue('user@acme.com');
    expect(passwordInput).toHaveValue('pass1234');
  });

  it('navega a /organizations para PLATFORM_ADMIN ignorando redirect no permitido', async () => {
    const user = userEvent.setup();
    const platformSession: SessionResponse = {
      accessToken: 'jwt-platform',
      expiresIn: 900,
      tokenType: 'Bearer',
      user: {
        id: 'user-admin',
        email: 'admin@nexoit.local',
        fullName: 'Platform Admin',
        platformRole: 'PLATFORM_ADMIN',
      },
      activeOrganization: null,
      organizations: [],
      requiresOrganizationSelection: false,
    };
    mockedAuthApi.login.mockResolvedValueOnce(platformSession);

    renderLoginPage('/login?redirect=%2Ftickets');

    await user.type(
      screen.getByLabelText('Correo electrónico'),
      'admin@nexoit.local',
    );
    await user.type(screen.getByLabelText('Contraseña'), 'Pass1234!');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    const dest = await screen.findByTestId('organizations-dest');
    expect(dest).toHaveTextContent('/organizations');
    expect(mockedAuthApi.selectOrganization).not.toHaveBeenCalled();
    expect(mockedPublishAuthEvent).toHaveBeenCalledWith({
      type: 'SESSION_ESTABLISHED',
      userId: 'user-admin',
      activeOrganizationId: null,
      requiresOrganizationSelection: false,
    });
  });

  it('auto-selecciona organización única y respeta redirect válido', async () => {
    const user = userEvent.setup();
    const pendingSingle: SessionResponse = {
      accessToken: null,
      expiresIn: null,
      tokenType: null,
      user: {
        id: 'user-msp',
        email: 'tech@msp.local',
        fullName: 'Tech MSP',
        platformRole: null,
      },
      activeOrganization: null,
      organizations: [
        {
          id: 'org-1',
          name: 'MSP Central',
          slug: 'msp-central',
          type: 'MSP',
          mspId: null,
          role: 'MSP_TECHNICIAN',
        },
      ],
      requiresOrganizationSelection: true,
    };
    const activeSingle: SessionResponse = {
      ...pendingSingle,
      accessToken: 'jwt-msp',
      expiresIn: 900,
      tokenType: 'Bearer',
      activeOrganization: pendingSingle.organizations[0]!,
      requiresOrganizationSelection: false,
    };

    mockedAuthApi.login.mockResolvedValueOnce(pendingSingle);
    mockedAuthApi.selectOrganization.mockResolvedValueOnce(activeSingle);

    renderLoginPage('/login?redirect=%2Ftickets');

    await user.type(
      screen.getByLabelText('Correo electrónico'),
      'tech@msp.local',
    );
    await user.type(screen.getByLabelText('Contraseña'), 'Pass1234!');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    const dest = await screen.findByTestId('tickets-dest');
    expect(dest).toHaveTextContent('/tickets');
    expect(mockedAuthApi.selectOrganization).toHaveBeenCalledWith('org-1');
    expect(mockedPublishAuthEvent).toHaveBeenCalledWith({
      type: 'SESSION_ESTABLISHED',
      userId: 'user-msp',
      activeOrganizationId: 'org-1',
      requiresOrganizationSelection: false,
    });
  });

  it('cae a /select-organization si falla la auto-selección de organización única', async () => {
    const user = userEvent.setup();
    const pendingSingle: SessionResponse = {
      accessToken: null,
      expiresIn: null,
      tokenType: null,
      user: {
        id: 'user-msp',
        email: 'tech@msp.local',
        fullName: 'Tech MSP',
        platformRole: null,
      },
      activeOrganization: null,
      organizations: [
        {
          id: 'org-1',
          name: 'MSP Central',
          slug: 'msp-central',
          type: 'MSP',
          mspId: null,
          role: 'MSP_TECHNICIAN',
        },
      ],
      requiresOrganizationSelection: true,
    };

    mockedAuthApi.login.mockResolvedValueOnce(pendingSingle);
    mockedAuthApi.selectOrganization.mockRejectedValueOnce({
      status: 500,
      message: 'Error interno',
      messages: ['Error interno'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    } satisfies ApiError);

    renderLoginPage('/login?redirect=%2Ftickets');

    await user.type(
      screen.getByLabelText('Correo electrónico'),
      'tech@msp.local',
    );
    await user.type(screen.getByLabelText('Contraseña'), 'Pass1234!');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    const dest = await screen.findByTestId('select-org-dest');
    expect(dest).toHaveTextContent('/select-organization?redirect=%2Ftickets');
    expect(dest).toHaveTextContent(
      'No pudimos seleccionar tu organización automáticamente. Elegila manualmente para continuar.',
    );
    expect(useAuthStore.getState().status).toBe('pending_organization');
  });

  it('navega a /select-organization preservando ?redirect= cuando hay múltiples organizaciones', async () => {
    const user = userEvent.setup();
    const multiOrgSession: SessionResponse = {
      accessToken: null,
      expiresIn: null,
      tokenType: null,
      user: {
        id: 'user-multi',
        email: 'multi@msp.local',
        fullName: 'Multi Org',
        platformRole: null,
      },
      activeOrganization: null,
      organizations: [
        {
          id: 'org-1',
          name: 'MSP Central',
          slug: 'msp-central',
          type: 'MSP',
          mspId: null,
          role: 'MSP_ADMIN',
        },
        {
          id: 'org-2',
          name: 'Acme Client',
          slug: 'acme-client',
          type: 'CLIENT',
          mspId: 'org-1',
          role: 'CLIENT_ADMIN',
        },
      ],
      requiresOrganizationSelection: true,
    };

    mockedAuthApi.login.mockResolvedValueOnce(multiOrgSession);

    renderLoginPage('/login?redirect=%2Fassets');

    await user.type(
      screen.getByLabelText('Correo electrónico'),
      'multi@msp.local',
    );
    await user.type(screen.getByLabelText('Contraseña'), 'Pass1234!');
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));

    const dest = await screen.findByTestId('select-org-dest');
    expect(dest).toHaveTextContent('/select-organization?redirect=%2Fassets');
    expect(mockedAuthApi.selectOrganization).not.toHaveBeenCalled();
    expect(useAuthStore.getState().status).toBe('pending_organization');
  });
});
