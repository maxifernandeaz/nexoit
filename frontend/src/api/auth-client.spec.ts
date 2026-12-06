import type { InternalAxiosRequestConfig } from 'axios';
import { describe, expect, it } from 'vitest';
import { authClient } from './auth-client';
import { isApiError } from './error-normalizer';

function captureRequestConfig(
  method: string,
  url: string,
): Promise<InternalAxiosRequestConfig> {
  return new Promise((resolve, reject) => {
    authClient
      .request({
        method,
        url,
        adapter: async (config) => {
          resolve(config);
          return {
            data: {},
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
          };
        },
      })
      .catch(reject);
  });
}

describe('authClient', () => {
  it('configura withCredentials en true', () => {
    expect(authClient.defaults.withCredentials).toBe(true);
  });

  it('envía X-CSRF-Protection: 1 exclusivamente en POST /auth/refresh, /auth/organizations/select y /auth/logout', async () => {
    const refreshCfg = await captureRequestConfig('POST', '/auth/refresh');
    const selectCfg = await captureRequestConfig(
      'POST',
      '/auth/organizations/select?foo=1',
    );
    const logoutCfg = await captureRequestConfig('POST', '/auth/logout/');

    expect(refreshCfg.headers.get('X-CSRF-Protection')).toBe('1');
    expect(selectCfg.headers.get('X-CSRF-Protection')).toBe('1');
    expect(logoutCfg.headers.get('X-CSRF-Protection')).toBe('1');

    const loginCfg = await captureRequestConfig('POST', '/auth/login');
    const meCfg = await captureRequestConfig('GET', '/auth/me');
    const orgsCfg = await captureRequestConfig('GET', '/auth/organizations');

    expect(loginCfg.headers.get('X-CSRF-Protection')).toBeUndefined();
    expect(meCfg.headers.get('X-CSRF-Protection')).toBeUndefined();
    expect(orgsCfg.headers.get('X-CSRF-Protection')).toBeUndefined();
  });

  it('normaliza errores de respuesta a ApiError', async () => {
    await expect(
      authClient.post(
        '/auth/login',
        {},
        {
          adapter: async (config) => {
            throw {
              isAxiosError: true,
              config,
              response: {
                status: 401,
                statusText: 'Unauthorized',
                headers: {},
                config,
                data: { statusCode: 401, message: 'Credenciales inválidas' },
              },
            };
          },
        },
      ),
    ).rejects.toSatisfy(
      (err: unknown) =>
        isApiError(err) &&
        err.status === 401 &&
        err.message === 'Credenciales inválidas',
    );
  });
});
