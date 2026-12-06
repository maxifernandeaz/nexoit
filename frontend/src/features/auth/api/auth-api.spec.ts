import type { InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authClient } from '@/api/auth-client';
import { isApiError } from '@/api/error-normalizer';
import type {
  OrganizationsResponse,
  SessionResponse,
} from '@/api/generated';
import {
  SESSION_LOCK_NAME,
  SessionLockError,
} from '@/api/session-coordinator';
import { authApi } from './auth-api';

const sampleSession: SessionResponse = {
  accessToken: 'jwt-token',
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

describe('authApi', () => {
  let originalAdapter: typeof authClient.defaults.adapter;
  let lockRequestSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    originalAdapter = authClient.defaults.adapter;
    lockRequestSpy = vi.fn(
      async <T>(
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
    );

    vi.stubGlobal('navigator', {
      locks: { request: lockRequestSpy },
    });
  });

  afterEach(() => {
    authClient.defaults.adapter = originalAdapter;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('ejecuta login bajo Web Lock compartido y normaliza errores HTTP', async () => {
    authClient.defaults.adapter = async (config) => {
      expect(config.method).toBe('post');
      expect(config.url).toBe('/auth/login');
      return {
        data: sampleSession,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const result = await authApi.login({
      email: 'admin@nexoit.local',
      password: 'Password123!',
    });

    expect(result).toEqual(sampleSession);
    expect(lockRequestSpy).toHaveBeenCalledTimes(1);
    expect(lockRequestSpy.mock.calls[0]?.[0]).toBe(SESSION_LOCK_NAME);

    authClient.defaults.adapter = async (config) => {
      throw makeAxiosHttpError(401, 'Credenciales inválidas', config);
    };

    await expect(
      authApi.login({
        email: 'admin@nexoit.local',
        password: 'wrong',
      }),
    ).rejects.toSatisfy(
      (error: unknown) =>
        isApiError(error) &&
        error.status === 401 &&
        error.message === 'Credenciales inválidas',
    );
  });

  it('ejecuta selectOrganization y logout bajo Web Lock con cabecera X-CSRF-Protection: 1', async () => {
    const seenHeaders: Array<{ url: string | undefined; csrf: unknown }> = [];

    authClient.defaults.adapter = async (config) => {
      seenHeaders.push({
        url: config.url,
        csrf: config.headers.get('X-CSRF-Protection'),
      });
      return {
        data: config.url === '/auth/logout' ? undefined : sampleSession,
        status: config.url === '/auth/logout' ? 204 : 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const selected = await authApi.selectOrganization(
      '11111111-1111-4111-8111-111111111111',
    );
    await authApi.logout();

    expect(selected).toEqual(sampleSession);
    expect(lockRequestSpy).toHaveBeenCalledTimes(2);
    expect(seenHeaders).toEqual([
      { url: '/auth/organizations/select', csrf: '1' },
      { url: '/auth/logout', csrf: '1' },
    ]);
  });

  it('rechaza login, selectOrganization y logout en fail-closed sin enviar HTTP cuando Web Locks no está disponible', async () => {
    vi.stubGlobal('navigator', {});
    const adapterSpy = vi.fn();
    authClient.defaults.adapter = adapterSpy;

    const expectedMessage = new SessionLockError('LOCK_UNAVAILABLE').message;

    await expect(
      authApi.login({ email: 'a@b.com', password: 'secret' }),
    ).rejects.toSatisfy(
      (error: unknown) =>
        isApiError(error) &&
        error.status === null &&
        error.message === expectedMessage,
    );

    await expect(
      authApi.selectOrganization('11111111-1111-4111-8111-111111111111'),
    ).rejects.toSatisfy(
      (error: unknown) =>
        isApiError(error) &&
        error.status === null &&
        error.message === expectedMessage,
    );

    await expect(authApi.logout()).rejects.toSatisfy(
      (error: unknown) =>
        isApiError(error) &&
        error.status === null &&
        error.message === expectedMessage,
    );

    expect(adapterSpy).not.toHaveBeenCalled();
  });

  it('consulta getMe y getOrganizations sin requerir Web Lock y normaliza errores', async () => {
    vi.stubGlobal('navigator', {});

    const orgsPayload: OrganizationsResponse = {
      organizations: sampleSession.organizations,
    };

    authClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/me') {
        return {
          data: { ...sampleSession, accessToken: null },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      }
      if (config.url === '/auth/organizations') {
        return {
          data: orgsPayload,
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      }
      throw makeAxiosHttpError(404, 'No encontrado', config);
    };

    const me = await authApi.getMe();
    const orgs = await authApi.getOrganizations();

    expect(me.user.id).toBe('user-1');
    expect(orgs.organizations).toHaveLength(1);

    authClient.defaults.adapter = async (config) => {
      throw makeAxiosHttpError(401, 'Sesión expirada', config);
    };

    await expect(authApi.getOrganizations()).rejects.toSatisfy(
      (error: unknown) => isApiError(error) && error.status === 401,
    );
  });
});
