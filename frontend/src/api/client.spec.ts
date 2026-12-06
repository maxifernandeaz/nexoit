import { beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '@/stores/auth.store';
import { apiClient } from './client';

describe('apiClient', () => {
  beforeEach(() => {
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
});
