import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiError } from '@/api/error-normalizer';
import { useBootstrapSession } from '@/features/auth/hooks/use-bootstrap-session';
import { SessionBootstrapGate } from './session-bootstrap-gate';

vi.mock('@/features/auth/hooks/use-bootstrap-session', () => ({
  useBootstrapSession: vi.fn(),
  isBootstrapInProgress: vi.fn(() => false),
}));

const mockedUseBootstrapSession = vi.mocked(useBootstrapSession);

describe('SessionBootstrapGate', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('muestra vista de carga accesible mientras status es unknown sin error y no monta children', () => {
    mockedUseBootstrapSession.mockReturnValue({
      status: 'unknown',
      bootstrapError: null,
      isRetrying: false,
      retry: vi.fn(),
    });

    render(
      <SessionBootstrapGate>
        <div data-testid="app-content">Contenido principal</div>
      </SessionBootstrapGate>,
    );

    const statusRegion = screen.getByRole('status');
    expect(statusRegion).toHaveAttribute('aria-live', 'polite');
    expect(statusRegion).toHaveTextContent('Verificando sesión...');
    expect(screen.queryByTestId('app-content')).not.toBeInTheDocument();
  });

  it('muestra pantalla de recuperación con alerta y botón Reintentar ante error transitorio', async () => {
    const user = userEvent.setup();
    const retrySpy = vi.fn();
    const networkError: ApiError = {
      status: null,
      message: 'No se pudo conectar con el servidor',
      messages: ['No se pudo conectar con el servidor'],
      isNetworkError: true,
      isTimeout: false,
      isAborted: false,
    };

    mockedUseBootstrapSession.mockReturnValue({
      status: 'unknown',
      bootstrapError: networkError,
      isRetrying: false,
      retry: retrySpy,
    });

    render(
      <SessionBootstrapGate>
        <div data-testid="app-content">Contenido principal</div>
      </SessionBootstrapGate>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'No pudimos verificar tu sesión',
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'No se pudo conectar con el servidor',
    );
    expect(screen.queryByTestId('app-content')).not.toBeInTheDocument();

    const retryButton = screen.getByRole('button', { name: 'Reintentar' });
    await user.click(retryButton);
    expect(retrySpy).toHaveBeenCalledTimes(1);
  });

  it('deshabilita el botón y muestra "Reintentando..." mientras isRetrying es true', () => {
    mockedUseBootstrapSession.mockReturnValue({
      status: 'unknown',
      bootstrapError: {
        status: 503,
        message: 'Servicio no disponible',
        messages: ['Servicio no disponible'],
        isNetworkError: false,
        isTimeout: false,
        isAborted: false,
      },
      isRetrying: true,
      retry: vi.fn(),
    });

    render(
      <SessionBootstrapGate>
        <div>Contenido</div>
      </SessionBootstrapGate>,
    );

    const button = screen.getByRole('button', { name: 'Reintentando...' });
    expect(button).toBeDisabled();
  });

  it.each([
    'authenticated',
    'unauthenticated',
    'pending_organization',
  ] as const)(
    'renderiza children cuando el estado resuelto es %s',
    (resolvedStatus) => {
      mockedUseBootstrapSession.mockReturnValue({
        status: resolvedStatus,
        bootstrapError: null,
        isRetrying: false,
        retry: vi.fn(),
      });

      render(
        <SessionBootstrapGate>
          <div data-testid="app-content">Contenido principal</div>
        </SessionBootstrapGate>,
      );

      expect(screen.getByTestId('app-content')).toBeInTheDocument();
      expect(
        screen.queryByText('Verificando sesión...'),
      ).not.toBeInTheDocument();
    },
  );
});
