import { StrictMode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { InternalAxiosRequestConfig } from 'axios';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authClient } from '@/api/auth-client';
import type { ApiError } from '@/api/error-normalizer';
import type { InvitationPreviewResponse } from '@/api/generated';
import { SessionBootstrapGate } from '@/app/providers/session-bootstrap-gate';
import { SessionBridge } from '@/app/providers/session-bridge';
import { AppRouter } from '@/app/router/app-router';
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
      await screen.findByText('El formato del token de invitación no es válido.'),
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
      await screen.findByText('El formato del token de invitación no es válido.'),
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
    authClient.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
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
