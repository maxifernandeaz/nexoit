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
});
