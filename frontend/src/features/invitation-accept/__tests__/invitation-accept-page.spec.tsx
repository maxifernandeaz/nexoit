import { StrictMode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { InternalAxiosRequestConfig } from 'axios';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authClient } from '@/api/auth-client';
import type { ApiError } from '@/api/error-normalizer';
import type {
  AcceptInvitationResponse,
  InvitationPreviewResponse,
} from '@/api/generated';
import { SessionBootstrapGate } from '@/app/providers/session-bootstrap-gate';
import { SessionBridge } from '@/app/providers/session-bridge';
import { AppRouter } from '@/app/router/app-router';
import { authApi } from '@/features/auth/api/auth-api';
import { createAppQueryClient } from '@/lib/query-client';
import { useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';
import { invitationAcceptApi } from '../api/invitation-accept-api';
import { InvitationAcceptPage } from '../pages/invitation-accept-page';

vi.mock('../api/invitation-accept-api', () => ({
  invitationAcceptApi: {
    preview: vi.fn(),
    accept: vi.fn(),
  },
}));

vi.mock('@/features/auth/api/auth-api', () => ({
  authApi: {
    login: vi.fn(),
    selectOrganization: vi.fn(),
    logout: vi.fn(),
    refresh: vi.fn(),
  },
}));

const VALID_TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE';

const VALID_PREVIEW: InvitationPreviewResponse = {
  email: 'invitada@acme.com',
  organizationId: 'org-1',
  organizationName: 'Acme Corp',
  organizationType: 'CLIENT',
  role: 'CLIENT_USER',
  expiresAt: '2026-12-30T15:30:00.000Z',
  existingUser: false,
};

function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location-probe">
      {`${location.pathname}${location.search}${location.hash}`}
    </output>
  );
}

function makeApiError(
  status: number,
  message: string,
  extra?: Partial<ApiError>,
): ApiError {
  return {
    status,
    message,
    messages: [message],
    isNetworkError: false,
    isTimeout: false,
    isAborted: false,
    ...extra,
  };
}

function renderPage(initialEntry: string, options?: { strictMode?: boolean }) {
  const queryClient = createAppQueryClient();
  const content = (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <LocationProbe />
        <InvitationAcceptPage />
      </MemoryRouter>
    </QueryClientProvider>
  );

  return render(
    options?.strictMode ? <StrictMode>{content}</StrictMode> : content,
  );
}

describe('InvitationAcceptPage - token y preview (Paso 5)', () => {
  let originalAuthAdapter: typeof authClient.defaults.adapter;

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    originalAuthAdapter = authClient.defaults.adapter;
    useAuthStore.setState({
      status: 'unauthenticated',
      sessionEpoch: 0,
      accessToken: null,
      expiresIn: null,
      user: null,
      activeOrganization: null,
      organizations: [],
      isTransitioningContext: false,
    });
    useUiStore.setState({
      sidebarCollapsed: false,
      mobileNavOpen: false,
      contextBanner: null,
    });
  });

  afterEach(() => {
    authClient.defaults.adapter = originalAuthAdapter;
    vi.unstubAllGlobals();
  });

  it('lee el token desde #token=..., limpia el fragmento preservando query y muestra la invitación válida', async () => {
    vi.mocked(invitationAcceptApi.preview).mockResolvedValueOnce(VALID_PREVIEW);

    renderPage(`/invitations/accept?utm=email#token=${VALID_TOKEN}`);

    await waitFor(() => {
      expect(screen.getByText('Acme Corp')).toBeInTheDocument();
    });

    expect(screen.getByText('Usuario Cliente')).toBeInTheDocument();
    expect(screen.getByText('invitada@acme.com')).toBeInTheDocument();
    expect(invitationAcceptApi.preview).toHaveBeenCalledTimes(1);
    expect(invitationAcceptApi.preview).toHaveBeenCalledWith(VALID_TOKEN);
    expect(screen.getByTestId('location-probe')).toHaveTextContent(
      '/invitations/accept?utm=email',
    );
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('bajo StrictMode envía preview una sola vez y no pierde el token', async () => {
    vi.mocked(invitationAcceptApi.preview).mockResolvedValueOnce(VALID_PREVIEW);

    renderPage(`/invitations/accept#token=${VALID_TOKEN}`, {
      strictMode: true,
    });

    await waitFor(() => {
      expect(screen.getByText('Acme Corp')).toBeInTheDocument();
    });

    expect(invitationAcceptApi.preview).toHaveBeenCalledTimes(1);
    expect(invitationAcceptApi.preview).toHaveBeenCalledWith(VALID_TOKEN);
    expect(screen.getByTestId('location-probe')).toHaveTextContent(
      '/invitations/accept',
    );
  });

  it('sin fragmento permite pegar el token y valida formato antes de llamar al backend', async () => {
    const user = userEvent.setup();
    vi.mocked(invitationAcceptApi.preview).mockResolvedValueOnce(VALID_PREVIEW);

    renderPage('/invitations/accept');

    const input = screen.getByLabelText('Token de invitación');
    await user.type(input, 'token-corto');
    await user.click(
      screen.getByRole('button', { name: 'Validar invitación' }),
    );

    expect(
      await screen.findByText(
        'El formato del token de invitación no es válido.',
      ),
    ).toBeInTheDocument();
    expect(invitationAcceptApi.preview).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, VALID_TOKEN);
    await user.click(
      screen.getByRole('button', { name: 'Validar invitación' }),
    );

    await waitFor(() => {
      expect(screen.getByText('Acme Corp')).toBeInTheDocument();
    });
    expect(invitationAcceptApi.preview).toHaveBeenCalledTimes(1);
    expect(invitationAcceptApi.preview).toHaveBeenCalledWith(VALID_TOKEN);
  });

  it('muestra error local cuando el fragmento trae un token inválido y permite ingresar otro', async () => {
    const user = userEvent.setup();
    renderPage('/invitations/accept#token=invalido');

    expect(
      await screen.findByText(
        'El formato del token de invitación no es válido.',
      ),
    ).toBeInTheDocument();
    expect(invitationAcceptApi.preview).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('button', { name: 'Ingresar otro token' }),
    );
    expect(screen.getByLabelText('Token de invitación')).toBeInTheDocument();
  });

  it('ante 404 en preview muestra el mensaje genérico y permite ingresar otro token', async () => {
    const user = userEvent.setup();
    vi.mocked(invitationAcceptApi.preview).mockRejectedValueOnce(
      makeApiError(404, 'Invitación expirada'),
    );

    renderPage(`/invitations/accept#token=${VALID_TOKEN}`);

    expect(
      await screen.findByText(
        'La invitación no es válida o expiró. Pedí una nueva a tu administrador.',
      ),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Ingresar otro token' }),
    );
    expect(screen.getByLabelText('Token de invitación')).toBeInTheDocument();
  });

  it('en arranque real sin sesión (refresh inicial 401) llega al estado Válida', async () => {
    useAuthStore.setState({ status: 'unknown' });
    vi.stubGlobal('navigator', {
      locks: {
        request: async <T,>(
          _name: string,
          optionsOrCallback: LockOptions | (() => Promise<T>),
          maybeCallback?: () => Promise<T>,
        ): Promise<T> => {
          const callback =
            typeof optionsOrCallback === 'function'
              ? optionsOrCallback
              : maybeCallback!;
          return callback();
        },
      },
    });
    authClient.defaults.adapter = async (
      config: InternalAxiosRequestConfig,
    ) => {
      throw {
        isAxiosError: true,
        config,
        response: {
          status: 401,
          statusText: 'Unauthorized',
          headers: {},
          config,
          data: { statusCode: 401, message: 'No autenticado' },
        },
      };
    };
    vi.mocked(invitationAcceptApi.preview).mockResolvedValueOnce(VALID_PREVIEW);

    const queryClient = createAppQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter
          initialEntries={[`/invitations/accept#token=${VALID_TOKEN}`]}
        >
          <LocationProbe />
          <SessionBridge />
          <SessionBootstrapGate>
            <AppRouter />
          </SessionBootstrapGate>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Acme Corp')).toBeInTheDocument();
    });
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(invitationAcceptApi.preview).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('location-probe')).toHaveTextContent(
      '/invitations/accept',
    );
  });
});

describe('InvitationAcceptPage - formularios, accept y éxito (Paso 6)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      status: 'unauthenticated',
      sessionEpoch: 0,
      accessToken: null,
      expiresIn: null,
      user: null,
      activeOrganization: null,
      organizations: [],
      isTransitioningContext: false,
    });
    useUiStore.setState({
      sidebarCollapsed: false,
      mobileNavOpen: false,
      contextBanner: null,
    });
  });

  it('permite crear cuenta nueva enviando { token, password, fullName } sin trim en password y muestra acceso a /login', async () => {
    const user = userEvent.setup();
    vi.mocked(invitationAcceptApi.preview).mockResolvedValueOnce(VALID_PREVIEW);
    vi.mocked(invitationAcceptApi.accept).mockResolvedValueOnce(
      {} as AcceptInvitationResponse,
    );

    renderPage(`/invitations/accept#token=${VALID_TOKEN}`);

    await screen.findByLabelText('Nombre completo');

    await user.type(screen.getByLabelText('Nombre completo'), '  Ana García  ');
    await user.type(
      screen.getByLabelText('Contraseña'),
      '  ClaveSegura!2026  ',
    );
    await user.type(
      screen.getByLabelText('Confirmar contraseña'),
      '  ClaveSegura!2026  ',
    );
    await user.click(
      screen.getByRole('button', {
        name: 'Crear cuenta y aceptar invitación',
      }),
    );

    await waitFor(() => {
      expect(screen.getByText('Invitación aceptada')).toBeInTheDocument();
    });

    expect(invitationAcceptApi.accept).toHaveBeenCalledTimes(1);
    expect(invitationAcceptApi.accept).toHaveBeenCalledWith({
      token: VALID_TOKEN,
      password: '  ClaveSegura!2026  ',
      fullName: 'Ana García',
    });
    expect(
      screen.getByRole('link', { name: 'Ir a iniciar sesión' }),
    ).toHaveAttribute('href', '/login');
  });

  it('en cuenta existente acepta contraseña actual sin reglas de complejidad y maneja 401 en el campo contraseña', async () => {
    const user = userEvent.setup();
    vi.mocked(invitationAcceptApi.preview).mockResolvedValueOnce({
      ...VALID_PREVIEW,
      existingUser: true,
    });
    vi.mocked(invitationAcceptApi.accept)
      .mockRejectedValueOnce(makeApiError(401, 'Contraseña actual incorrecta'))
      .mockResolvedValueOnce({} as AcceptInvitationResponse);

    renderPage(`/invitations/accept#token=${VALID_TOKEN}`);

    const passwordInput = await screen.findByLabelText('Contraseña actual');
    await user.type(passwordInput, 'clave-corta');
    await user.click(
      screen.getByRole('button', { name: 'Aceptar invitación' }),
    );

    expect(
      await screen.findByText('Contraseña actual incorrecta'),
    ).toBeInTheDocument();
    expect(passwordInput).toHaveAttribute('aria-invalid', 'true');

    await user.clear(passwordInput);
    await user.type(passwordInput, 'correcta');
    await user.click(
      screen.getByRole('button', { name: 'Aceptar invitación' }),
    );

    await waitFor(() => {
      expect(screen.getByText('Invitación aceptada')).toBeInTheDocument();
    });
    expect(invitationAcceptApi.accept).toHaveBeenLastCalledWith({
      token: VALID_TOKEN,
      password: 'correcta',
    });
  });

  it('ante 401 o 409 en cuenta nueva repite preview y cambia al formulario de cuenta existente si existingUser pasó a true', async () => {
    const user = userEvent.setup();
    vi.mocked(invitationAcceptApi.preview)
      .mockResolvedValueOnce({ ...VALID_PREVIEW, existingUser: false })
      .mockResolvedValueOnce({ ...VALID_PREVIEW, existingUser: true });
    vi.mocked(invitationAcceptApi.accept).mockRejectedValueOnce(
      makeApiError(409, 'La cuenta ya existe'),
    );

    renderPage(`/invitations/accept#token=${VALID_TOKEN}`);

    await screen.findByLabelText('Nombre completo');
    await user.type(screen.getByLabelText('Nombre completo'), 'Ana García');
    await user.type(screen.getByLabelText('Contraseña'), 'ClaveSegura!2026');
    await user.type(
      screen.getByLabelText('Confirmar contraseña'),
      'ClaveSegura!2026',
    );
    await user.click(
      screen.getByRole('button', {
        name: 'Crear cuenta y aceptar invitación',
      }),
    );

    expect(
      await screen.findByText(
        'Ya existe una cuenta con este email. Ingresá tu contraseña actual.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Contraseña actual')).toBeInTheDocument();
    expect(invitationAcceptApi.preview).toHaveBeenCalledTimes(2);
  });

  it('ante 400 en accept muestra los mensajes del backend y conserva los datos del formulario', async () => {
    const user = userEvent.setup();
    vi.mocked(invitationAcceptApi.preview).mockResolvedValueOnce(VALID_PREVIEW);
    vi.mocked(invitationAcceptApi.accept).mockRejectedValueOnce({
      status: 400,
      message: 'La contraseña fue rechazada por el servidor',
      messages: ['La contraseña fue rechazada por el servidor'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    } satisfies ApiError);

    renderPage(`/invitations/accept#token=${VALID_TOKEN}`);

    const nameInput = await screen.findByLabelText('Nombre completo');
    await user.type(nameInput, 'Ana García');
    await user.type(screen.getByLabelText('Contraseña'), 'ClaveSegura!2026');
    await user.type(
      screen.getByLabelText('Confirmar contraseña'),
      'ClaveSegura!2026',
    );
    await user.click(
      screen.getByRole('button', {
        name: 'Crear cuenta y aceptar invitación',
      }),
    );

    expect(
      await screen.findByText('La contraseña fue rechazada por el servidor'),
    ).toBeInTheDocument();
    expect(nameInput).toHaveValue('Ana García');
  });

  it('ante 404 en accept sugiere iniciar sesión y ante 5xx/timeout no reintenta automáticamente', async () => {
    const user = userEvent.setup();
    vi.mocked(invitationAcceptApi.preview).mockResolvedValueOnce({
      ...VALID_PREVIEW,
      existingUser: true,
    });
    vi.mocked(invitationAcceptApi.accept)
      .mockRejectedValueOnce({
        status: null,
        message: 'Tiempo de espera agotado',
        messages: ['Tiempo de espera agotado'],
        isNetworkError: false,
        isTimeout: true,
        isAborted: false,
      } satisfies ApiError)
      .mockRejectedValueOnce(makeApiError(404, 'No encontrada'));

    renderPage(`/invitations/accept#token=${VALID_TOKEN}`);

    const passwordInput = await screen.findByLabelText('Contraseña actual');
    await user.type(passwordInput, 'MiClave123');
    await user.click(
      screen.getByRole('button', { name: 'Aceptar invitación' }),
    );

    expect(
      await screen.findByText('No pudimos confirmar el resultado.'),
    ).toBeInTheDocument();
    expect(invitationAcceptApi.accept).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', { name: 'Aceptar invitación' }),
    );

    expect(
      await screen.findByText('Si ya la habías enviado, probá iniciar sesión.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Ir a iniciar sesión' }),
    ).toHaveAttribute('href', '/login');
  });

  it('bloquea doble envío mientras accept está en curso y muestra 429 con Retry-After o genérico', async () => {
    const user = userEvent.setup();
    let rejectAccept!: (err: unknown) => void;
    vi.mocked(invitationAcceptApi.preview).mockResolvedValueOnce({
      ...VALID_PREVIEW,
      existingUser: true,
    });
    vi.mocked(invitationAcceptApi.accept).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectAccept = reject;
        }),
    );

    renderPage(`/invitations/accept#token=${VALID_TOKEN}`);

    await user.type(
      await screen.findByLabelText('Contraseña actual'),
      'MiClave123',
    );
    const submitBtn = screen.getByRole('button', {
      name: 'Aceptar invitación',
    });
    await user.click(submitBtn);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Aceptando invitación/i }),
      ).toBeDisabled();
    });
    expect(invitationAcceptApi.accept).toHaveBeenCalledTimes(1);

    await act(async () => {
      rejectAccept(
        makeApiError(429, 'Demasiados intentos', { retryAfterSeconds: 45 }),
      );
    });

    expect(
      await screen.findByText(
        'Demasiados intentos. Esperá 45 segundos antes de volver a intentar.',
      ),
    ).toBeInTheDocument();
  });

  it('con sesión abierta ejecuta useLogout al pulsar el botón de éxito y limpia contraseñas al cerrarse una sesión abierta', async () => {
    const user = userEvent.setup();
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'token-activo',
      user: {
        id: 'user-9',
        email: 'invitada@acme.com',
        fullName: 'Ana García',
        platformRole: null,
      },
      activeOrganization: null,
      organizations: [],
    });
    vi.mocked(invitationAcceptApi.preview).mockResolvedValueOnce(VALID_PREVIEW);
    vi.mocked(invitationAcceptApi.accept).mockResolvedValueOnce(
      {} as AcceptInvitationResponse,
    );
    vi.mocked(authApi.logout).mockResolvedValueOnce(undefined);

    const queryClient = createAppQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter
          initialEntries={[`/invitations/accept#token=${VALID_TOKEN}`]}
        >
          <LocationProbe />
          <Routes>
            <Route
              path="/invitations/accept"
              element={<InvitationAcceptPage />}
            />
            <Route path="/login" element={<div>Login destino</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const nameInput = await screen.findByLabelText('Nombre completo');
    const passwordInput = screen.getByLabelText('Contraseña');
    const confirmInput = screen.getByLabelText('Confirmar contraseña');

    await user.type(nameInput, 'Ana García');
    await user.type(passwordInput, 'ClaveSegura!2026');
    await user.type(confirmInput, 'ClaveSegura!2026');

    // Al cerrarse la sesión abierta, se limpian las contraseñas conservando el nombre
    act(() => {
      useAuthStore.getState().clearSession();
    });
    expect(passwordInput).toHaveValue('');
    expect(confirmInput).toHaveValue('');
    expect(nameInput).toHaveValue('Ana García');

    // Restauramos sesión abierta para verificar el botón de éxito con useLogout
    act(() => {
      useAuthStore.setState({
        status: 'authenticated',
        accessToken: 'token-activo',
      });
    });

    await user.type(passwordInput, 'ClaveSegura!2026');
    await user.type(confirmInput, 'ClaveSegura!2026');
    await user.click(
      screen.getByRole('button', {
        name: 'Crear cuenta y aceptar invitación',
      }),
    );

    const logoutSuccessBtn = await screen.findByRole('button', {
      name: 'Cerrar sesión e iniciar sesión nuevamente',
    });
    await user.click(logoutSuccessBtn);

    await waitFor(() => {
      expect(screen.getByText('Login destino')).toBeInTheDocument();
    });
    expect(authApi.logout).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().status).toBe('unauthenticated');
  });

  it('con sesión de otro email (incluso pending_organization) muestra el aviso sin bloquear accept', async () => {
    const user = userEvent.setup();
    useAuthStore.setState({
      status: 'pending_organization',
      accessToken: null,
      user: {
        id: 'user-other',
        email: 'otra.persona@nexoit.local',
        fullName: 'Otra Persona',
        platformRole: null,
      },
      activeOrganization: null,
      organizations: [],
    });
    vi.mocked(invitationAcceptApi.preview).mockResolvedValueOnce({
      ...VALID_PREVIEW,
      existingUser: true,
    });
    vi.mocked(invitationAcceptApi.accept).mockResolvedValueOnce(
      {} as AcceptInvitationResponse,
    );

    renderPage(`/invitations/accept#token=${VALID_TOKEN}`);

    expect(
      await screen.findByText(
        'Tenés la sesión de otra.persona@nexoit.local y esta invitación es para invitada@acme.com',
      ),
    ).toBeInTheDocument();

    await user.type(
      screen.getByLabelText('Contraseña actual'),
      'ClaveActual123',
    );
    await user.click(
      screen.getByRole('button', { name: 'Aceptar invitación' }),
    );

    await waitFor(() => {
      expect(screen.getByText('Invitación aceptada')).toBeInTheDocument();
    });
    expect(invitationAcceptApi.accept).toHaveBeenCalledTimes(1);
  });

  it('no muestra el aviso cuando el email de la sesión coincide con el de la invitación', async () => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'token-activo',
      user: {
        id: 'user-same',
        email: 'INVITADA@ACME.COM',
        fullName: 'Invitada',
        platformRole: null,
      },
      activeOrganization: null,
      organizations: [],
    });
    vi.mocked(invitationAcceptApi.preview).mockResolvedValueOnce(VALID_PREVIEW);

    renderPage(`/invitations/accept#token=${VALID_TOKEN}`);

    await screen.findByLabelText('Nombre completo');
    expect(screen.queryByText(/Tenés la sesión de/i)).not.toBeInTheDocument();
  });
});
