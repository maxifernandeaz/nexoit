import { StrictMode } from 'react';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authClient } from '@/api/auth-client';
import type { SessionResponse } from '@/api/generated';
import { useAuthStore } from '@/stores/auth.store';
import { useBootstrapSession } from './use-bootstrap-session';

const authenticatedSession: SessionResponse = {
  accessToken: 'bootstrap-jwt',
  expiresIn: 900,
  tokenType: 'Bearer',
  requiresOrganizationSelection: false,
  user: {
    id: 'user-1',
    email: 'admin@nexoit.local',
    fullName: 'Admin NexoIT',
    platformRole: null,
  },
  activeOrganization: {
    id: 'org-1',
    name: 'NexoIT MSP',
    slug: 'nexoit-msp',
    type: 'MSP',
    mspId: null,
    role: 'MSP_ADMIN',
  },
  organizations: [
    {
      id: 'org-1',
      name: 'NexoIT MSP',
      slug: 'nexoit-msp',
      type: 'MSP',
      mspId: null,
      role: 'MSP_ADMIN',
    },
  ],
};

function makeAxiosHttpError(
  status: number,
  message: string,
  config: InternalAxiosRequestConfig,
) {
  return {
    isAxiosError: true,
    config,
    response: {
      status,
      statusText: 'Error',
      headers: {},
      config,
      data: { statusCode: status, message },
    },
  };
}

describe('useBootstrapSession', () => {
  let originalAdapter: typeof authClient.defaults.adapter;

  beforeEach(() => {
    originalAdapter = authClient.defaults.adapter;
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

  afterEach(() => {
    authClient.defaults.adapter = originalAdapter;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('dispara exactamente un refreshSession bajo React.StrictMode cuando status es unknown', async () => {
    let refreshCalls = 0;
    authClient.defaults.adapter = async (config) => {
      refreshCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 15));
      return {
        data: authenticatedSession,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    function Probe() {
      const { status } = useBootstrapSession();
      return <span data-testid="status">{status}</span>;
    }

    const { getByTestId } = render(
      <StrictMode>
        <Probe />
      </StrictMode>,
    );

    await waitFor(() => {
      expect(getByTestId('status')).toHaveTextContent('authenticated');
    });

    expect(refreshCalls).toBe(1);
  });

  it('resuelve a unauthenticated de forma silenciosa (bootstrapError null) ante 401', async () => {
    authClient.defaults.adapter = async (config) => {
      throw makeAxiosHttpError(401, 'Sesión inválida o expirada', config);
    };

    const { result } = renderHook(() => useBootstrapSession());

    await waitFor(() => {
      expect(result.current.status).toBe('unauthenticated');
    });

    expect(result.current.bootstrapError).toBeNull();
    expect(result.current.isRetrying).toBe(false);
  });

  it('conserva status unknown ante error transitorio, expone bootstrapError y permite recuperar con retry()', async () => {
    let attempt = 0;
    authClient.defaults.adapter = async (config) => {
      attempt += 1;
      if (attempt === 1) {
        throw makeAxiosHttpError(
          503,
          'Servicio temporalmente no disponible',
          config,
        );
      }
      return {
        data: authenticatedSession,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const { result } = renderHook(() => useBootstrapSession());

    await waitFor(() => {
      expect(result.current.bootstrapError).not.toBeNull();
    });

    expect(result.current.status).toBe('unknown');
    expect(result.current.bootstrapError?.status).toBe(503);

    await act(async () => {
      result.current.retry();
    });

    await waitFor(() => {
      expect(result.current.status).toBe('authenticated');
    });

    expect(result.current.bootstrapError).toBeNull();
    expect(attempt).toBe(2);
  });

  it('no dispara POST /auth/refresh cuando el store ya no está en unknown', async () => {
    useAuthStore.setState({ status: 'unauthenticated' });

    const adapterSpy = vi.fn();
    authClient.defaults.adapter = adapterSpy;

    const { result } = renderHook(() => useBootstrapSession());

    expect(result.current.status).toBe('unauthenticated');
    expect(adapterSpy).not.toHaveBeenCalled();
  });
});
