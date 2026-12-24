import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth.store';
import { apiClient } from './client';
import { refreshSession } from './refresh-manager';

vi.mock('./refresh-manager', () => ({
  refreshSession: vi.fn(),
}));

describe('apiClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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

  it('configura withCredentials en true y omite Authorization cuando accessToken es null', async () => {
    expect(apiClient.defaults.withCredentials).toBe(true);

    let authHeader: unknown;
    await apiClient.get('/dashboard', {
      adapter: async (config) => {
        authHeader = config.headers.get('Authorization');
        return {
          data: {},
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });

    expect(authHeader).toBeUndefined();
  });

  it('inyecta Authorization: Bearer <token> desde useAuthStore cuando accessToken está presente', async () => {
    useAuthStore.setState({ accessToken: 'token-abc-123' });

    let authHeader: unknown;
    await apiClient.get('/dashboard', {
      adapter: async (config) => {
        authHeader = config.headers.get('Authorization');
        return {
          data: {},
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });

    expect(authHeader).toBe('Bearer token-abc-123');
  });

  it('elimina una cabecera Authorization residual cuando no hay token (null), preservando otros headers', async () => {
    useAuthStore.setState({ accessToken: null });

    let authHeader: unknown;
    let customHeader: unknown;
    await apiClient.get('/dashboard', {
      headers: {
        Authorization: 'Bearer stale-token-from-previous-session',
        'X-Custom-Header': 'keep-me',
      },
      adapter: async (config) => {
        authHeader = config.headers.get('Authorization');
        customHeader = config.headers.get('X-Custom-Header');
        return {
          data: {},
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });

    expect(authHeader).toBeUndefined();
    expect(customHeader).toBe('keep-me');
  });

  it('elimina una cabecera Authorization residual cuando accessToken es string vacío', async () => {
    useAuthStore.setState({ accessToken: '' });

    let authHeader: unknown;
    await apiClient.get('/dashboard', {
      headers: {
        Authorization: 'Bearer stale-token',
      },
      adapter: async (config) => {
        authHeader = config.headers.get('Authorization');
        return {
          data: {},
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });

    expect(authHeader).toBeUndefined();
  });

  it('elimina una cabecera Authorization residual cuando accessToken está compuesto exclusivamente por espacios', async () => {
    useAuthStore.setState({ accessToken: '   \t\n  ' });

    let authHeader: unknown;
    await apiClient.get('/dashboard', {
      headers: {
        Authorization: 'Bearer stale-token',
      },
      adapter: async (config) => {
        authHeader = config.headers.get('Authorization');
        return {
          data: {},
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });

    expect(authHeader).toBeUndefined();
  });

  it('reemplaza cualquier cabecera Authorization residual por el token actual cuando existe uno nuevo', async () => {
    useAuthStore.setState({ accessToken: 'fresh-current-token' });

    let authHeader: unknown;
    await apiClient.get('/dashboard', {
      headers: {
        Authorization: 'Bearer old-residual-token',
      },
      adapter: async (config) => {
        authHeader = config.headers.get('Authorization');
        return {
          data: {},
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });

    expect(authHeader).toBe('Bearer fresh-current-token');
  });

  it('omite refreshSession y rechaza directamente ante 401 con "Contraseña actual incorrecta" en PATCH /users/me/password', async () => {
    useAuthStore.setState({ accessToken: 'valid-token' });
    const adapter = vi.fn(async (config) => {
      throw new AxiosError(
        'Request failed with status code 401',
        'ERR_BAD_REQUEST',
        config,
        {},
        {
          status: 401,
          statusText: 'Unauthorized',
          headers: {},
          config,
          data: {
            statusCode: 401,
            message: 'Contraseña actual incorrecta',
          },
        },
      );
    });

    await expect(
      apiClient.patch(
        '/users/me/password',
        { currentPassword: 'wrong', newPassword: 'NewPassword123!' },
        { adapter },
      ),
    ).rejects.toMatchObject({
      status: 401,
      message: 'Contraseña actual incorrecta',
    });

    expect(refreshSession).not.toHaveBeenCalled();
    expect(adapter).toHaveBeenCalledTimes(1);
  });

  it('ejecuta refreshSession y reintenta una vez ante 401 por token vencido en PATCH /users/me/password', async () => {
    useAuthStore.setState({ accessToken: 'expired-token' });
    vi.mocked(refreshSession).mockImplementationOnce(async () => {
      useAuthStore.setState({ accessToken: 'refreshed-token' });
      return {
        accessToken: 'refreshed-token',
        expiresIn: 900,
        tokenType: 'Bearer',
        requiresOrganizationSelection: false,
        user: {
          id: 'user-1',
          email: 'user@nexoit.test',
          fullName: 'Usuario Prueba',
          platformRole: null,
        },
        activeOrganization: null,
        organizations: [],
      };
    });

    let callCount = 0;
    const seenAuthHeaders: Array<unknown> = [];
    const adapter = vi.fn(async (config) => {
      callCount += 1;
      seenAuthHeaders.push(config.headers.get('Authorization'));

      if (callCount === 1) {
        throw new AxiosError(
          'Request failed with status code 401',
          'ERR_BAD_REQUEST',
          config,
          {},
          {
            status: 401,
            statusText: 'Unauthorized',
            headers: new AxiosHeaders(),
            config,
            data: {
              statusCode: 401,
              message: 'Token de acceso inválido o expirado.',
            },
          },
        );
      }

      return {
        data: { message: 'Contraseña actualizada correctamente' },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    });

    const response = await apiClient.patch<{ message: string }>(
      '/users/me/password',
      { currentPassword: 'OldPassword123!', newPassword: 'NewPassword123!' },
      { adapter },
    );

    expect(response.data).toEqual({
      message: 'Contraseña actualizada correctamente',
    });
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(adapter).toHaveBeenCalledTimes(2);
    expect(seenAuthHeaders).toEqual([
      'Bearer expired-token',
      'Bearer refreshed-token',
    ]);
  });

  it.each(['/invitations/preview', '/invitations/accept'])(
    'omite refreshSession y rechaza directamente ante 401 en POST %s',
    async (endpoint) => {
      const adapter = vi.fn(async (config) => {
        throw new AxiosError(
          'Request failed with status code 401',
          'ERR_BAD_REQUEST',
          config,
          {},
          {
            status: 401,
            statusText: 'Unauthorized',
            headers: new AxiosHeaders(),
            config,
            data: {
              statusCode: 401,
              message: 'Credenciales inválidas',
            },
          },
        );
      });

      await expect(
        apiClient.post(endpoint, { token: 'a'.repeat(43) }, { adapter }),
      ).rejects.toMatchObject({
        status: 401,
        message: 'Credenciales inválidas',
      });

      expect(refreshSession).not.toHaveBeenCalled();
      expect(adapter).toHaveBeenCalledTimes(1);
    },
  );

  it('ejecuta refreshSession ante 401 en POST /invitations (no excluido)', async () => {
    useAuthStore.setState({ accessToken: 'expired-token' });
    vi.mocked(refreshSession).mockImplementationOnce(async () => {
      useAuthStore.setState({ accessToken: 'refreshed-token' });
      return {
        accessToken: 'refreshed-token',
        expiresIn: 900,
        tokenType: 'Bearer',
        requiresOrganizationSelection: false,
        user: {
          id: 'user-1',
          email: 'user@nexoit.test',
          fullName: 'Usuario Prueba',
          platformRole: null,
        },
        activeOrganization: null,
        organizations: [],
      };
    });

    let callCount = 0;
    const adapter = vi.fn(async (config) => {
      callCount += 1;
      if (callCount === 1) {
        throw new AxiosError(
          'Request failed with status code 401',
          'ERR_BAD_REQUEST',
          config,
          {},
          {
            status: 401,
            statusText: 'Unauthorized',
            headers: new AxiosHeaders(),
            config,
            data: {
              statusCode: 401,
              message: 'Token de acceso inválido o expirado.',
            },
          },
        );
      }

      return {
        data: { ok: true },
        status: 201,
        statusText: 'Created',
        headers: {},
        config,
      };
    });

    const response = await apiClient.post<{ ok: boolean }>(
      '/invitations',
      { email: 'user@nexoit.test' },
      { adapter },
    );

    expect(response.data).toEqual({ ok: true });
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(adapter).toHaveBeenCalledTimes(2);
  });
});
