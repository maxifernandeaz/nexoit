import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrganizationOption, SessionResponse } from '@/api/generated';
import { useAuthStore } from '@/stores/auth.store';
import { authClient } from './auth-client';
import { apiClient } from './client';
import { isApiError } from './error-normalizer';
import {
  refreshSession,
  registerOrganizationSelectionRequiredHandler,
  registerSessionInvalidatedHandler,
} from './refresh-manager';
import { SessionLockError } from './session-coordinator';

const mspOrg: OrganizationOption = {
  id: 'org-msp-1',
  name: 'NexoIT MSP',
  slug: 'nexoit-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const baseUser = {
  id: 'user-1',
  email: 'admin@nexoit.local',
  fullName: 'Admin MSP',
  platformRole: null,
};

function makeAuthenticatedSession(token = 'fresh-jwt-token'): SessionResponse {
  return {
    accessToken: token,
    expiresIn: 900,
    tokenType: 'Bearer',
    requiresOrganizationSelection: false,
    user: baseUser,
    activeOrganization: mspOrg,
    organizations: [mspOrg],
  };
}

function makePendingSession(): SessionResponse {
  return {
    accessToken: null,
    expiresIn: null,
    tokenType: null,
    requiresOrganizationSelection: true,
    user: baseUser,
    activeOrganization: null,
    organizations: [mspOrg],
  };
}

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

describe('refresh-manager (single-flight)', () => {
  let cleanups: Array<() => void> = [];
  let originalAuthAdapter: typeof authClient.defaults.adapter;

  beforeEach(() => {
    cleanups = [];
    originalAuthAdapter = authClient.defaults.adapter;
    vi.stubGlobal('navigator', {
      locks: {
        request: async <T>(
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
      status: 'authenticated',
      sessionEpoch: 1,
      accessToken: 'expired-token',
      expiresIn: 900,
      user: baseUser,
      activeOrganization: mspOrg,
      organizations: [mspOrg],
      isTransitioningContext: false,
    });
  });

  afterEach(() => {
    for (const cleanup of cleanups) {
      cleanup();
    }
    authClient.defaults.adapter = originalAuthAdapter;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('ejecuta un único POST /auth/refresh ante múltiples 401 paralelos en apiClient y reintenta cada request una vez', async () => {
    let refreshCalls = 0;
    let csrfHeaderOnRefresh: unknown;

    authClient.defaults.adapter = async (config) => {
      refreshCalls += 1;
      csrfHeaderOnRefresh = config.headers.get('X-CSRF-Protection');
      await new Promise((resolve) => setTimeout(resolve, 20));
      return {
        data: makeAuthenticatedSession('new-jwt-token'),
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const seenAuthHeaders: string[] = [];
    const adapter: AxiosAdapter = async (config) => {
      const authHeader = String(config.headers.get('Authorization') ?? '');
      seenAuthHeaders.push(authHeader);

      if (authHeader === 'Bearer expired-token') {
        throw makeAxiosHttpError(
          401,
          'Token de acceso inválido o expirado.',
          config,
        );
      }

      return {
        data: { ok: true, url: config.url },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const results = await Promise.all([
      apiClient.get('/dashboard', { adapter }),
      apiClient.get('/assets', { adapter }),
      apiClient.get('/tickets', { adapter }),
    ]);

    expect(refreshCalls).toBe(1);
    expect(csrfHeaderOnRefresh).toBe('1');
    expect(results.map((r) => r.data)).toEqual([
      { ok: true, url: '/dashboard' },
      { ok: true, url: '/assets' },
      { ok: true, url: '/tickets' },
    ]);
    expect(
      seenAuthHeaders.filter((h) => h === 'Bearer new-jwt-token'),
    ).toHaveLength(3);
    expect(useAuthStore.getState().accessToken).toBe('new-jwt-token');
  });

  it('reintenta como máximo una vez (_retry) sin entrar en bucle infinito si el segundo intento también devuelve 401', async () => {
    let refreshCalls = 0;
    authClient.defaults.adapter = async (config) => {
      refreshCalls += 1;
      return {
        data: makeAuthenticatedSession('still-rejected-token'),
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    let endpointCalls = 0;
    const adapter: AxiosAdapter = async (config) => {
      endpointCalls += 1;
      throw makeAxiosHttpError(
        401,
        'Token de acceso inválido o expirado.',
        config,
      );
    };

    await expect(apiClient.get('/dashboard', { adapter })).rejects.toSatisfy(
      (err: unknown) => isApiError(err) && err.status === 401,
    );

    expect(refreshCalls).toBe(1);
    expect(endpointCalls).toBe(2);
  });

  it('actualiza el store, dispara organizationSelectionRequiredHandler y no reintenta la petición cuando requiresOrganizationSelection es true', async () => {
    const orgSelectionSpy = vi.fn();
    cleanups.push(
      registerOrganizationSelectionRequiredHandler(orgSelectionSpy),
    );

    authClient.defaults.adapter = async (config) => ({
      data: makePendingSession(),
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    });

    let endpointCalls = 0;
    const adapter: AxiosAdapter = async (config) => {
      endpointCalls += 1;
      throw makeAxiosHttpError(401, 'Token expirado', config);
    };

    await expect(apiClient.get('/dashboard', { adapter })).rejects.toSatisfy(
      (err: unknown) => isApiError(err) && err.status === 401,
    );

    expect(endpointCalls).toBe(1);
    expect(orgSelectionSpy).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().status).toBe('pending_organization');
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('limpia la sesión y ejecuta sessionInvalidatedHandler únicamente cuando POST /auth/refresh responde 401', async () => {
    const invalidatedSpy = vi.fn();
    cleanups.push(registerSessionInvalidatedHandler(invalidatedSpy));

    authClient.defaults.adapter = async (config) => {
      throw makeAxiosHttpError(401, 'Sesión inválida o expirada', config);
    };

    await expect(refreshSession()).rejects.toSatisfy(
      (err: unknown) => isApiError(err) && err.status === 401,
    );

    expect(invalidatedSpy).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it.each([
    { status: 403, message: 'Origen no permitido' },
    { status: 429, message: 'Demasiadas solicitudes' },
    { status: 503, message: 'Servicio no disponible' },
  ])(
    'conserva la sesión local sin disparar sessionInvalidatedHandler cuando POST /auth/refresh responde $status',
    async ({ status, message }) => {
      const invalidatedSpy = vi.fn();
      cleanups.push(registerSessionInvalidatedHandler(invalidatedSpy));

      authClient.defaults.adapter = async (config) => {
        throw makeAxiosHttpError(status, message, config);
      };

      await expect(refreshSession()).rejects.toSatisfy(
        (err: unknown) =>
          isApiError(err) && err.status === status && err.message === message,
      );

      expect(invalidatedSpy).not.toHaveBeenCalled();
      expect(useAuthStore.getState().status).toBe('authenticated');
      expect(useAuthStore.getState().accessToken).toBe('expired-token');
    },
  );

  it('conserva la sesión local ante error de red en POST /auth/refresh y limpia inFlightRefresh para futuros reintentos', async () => {
    const invalidatedSpy = vi.fn();
    cleanups.push(registerSessionInvalidatedHandler(invalidatedSpy));

    let attempt = 0;
    authClient.defaults.adapter = async (config) => {
      attempt += 1;
      if (attempt === 1) {
        throw {
          isAxiosError: true,
          code: 'ERR_NETWORK',
          message: 'Network Error',
          config,
        };
      }
      return {
        data: makeAuthenticatedSession('recovered-token'),
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    await expect(refreshSession()).rejects.toSatisfy(
      (err: unknown) => isApiError(err) && err.isNetworkError === true,
    );

    expect(invalidatedSpy).not.toHaveBeenCalled();
    expect(useAuthStore.getState().status).toBe('authenticated');

    // Segundo intento posterior debe poder ejecutarse porque inFlightRefresh se limpió en finally
    const recovered = await refreshSession();
    expect(recovered.accessToken).toBe('recovered-token');
    expect(useAuthStore.getState().accessToken).toBe('recovered-token');
  });

  it('rechaza fail-closed sin enviar POST /auth/refresh cuando navigator.locks no está disponible', async () => {
    vi.stubGlobal('navigator', {});
    const adapterSpy = vi.fn(async (config: InternalAxiosRequestConfig) => ({
      data: makeAuthenticatedSession('should-not-run'),
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }));
    authClient.defaults.adapter = adapterSpy;

    const expectedLockError = new SessionLockError('LOCK_UNAVAILABLE');

    await expect(refreshSession()).rejects.toSatisfy(
      (err: unknown) =>
        isApiError(err) &&
        err.status === null &&
        err.message === expectedLockError.message,
    );
    expect(adapterSpy).not.toHaveBeenCalled();
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(useAuthStore.getState().accessToken).toBe('expired-token');
  });
});
