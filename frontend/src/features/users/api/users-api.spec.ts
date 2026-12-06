import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { apiClient } from '@/api/client';
import { isApiError } from '@/api/error-normalizer';
import type { UserListResponse, UserMemberResponse } from '@/api/generated';
import { MAX_SEARCH_LENGTH, USERS_PAGE_SIZE, usersApi } from './users-api';

const organizationId = '22222222-2222-4222-8222-222222222222';

const sampleMember: UserMemberResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'ana.garcia@acme.com',
  fullName: 'Ana García',
  userIsActive: true,
  membership: {
    id: '33333333-3333-4333-8333-333333333333',
    organizationId,
    role: 'CLIENT_USER',
    isActive: true,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const sampleListResponse: UserListResponse = {
  items: [sampleMember],
  meta: {
    total: 1,
    page: 1,
    limit: USERS_PAGE_SIZE,
    totalPages: 1,
  },
};

describe('usersApi', () => {
  let originalAdapter: typeof apiClient.defaults.adapter;

  beforeEach(() => {
    originalAdapter = apiClient.defaults.adapter;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('lista miembros normalizando search (trim + max 100) y propagando filtros y AbortSignal', async () => {
    const controller = new AbortController();
    const longSearch = `  ${'a'.repeat(125)}  `;

    apiClient.defaults.adapter = async (config) => {
      expect(config.method).toBe('get');
      expect(config.url).toBe('/users');
      expect(config.signal).toBe(controller.signal);
      expect(config.params).toEqual({
        organizationId,
        page: 2,
        limit: USERS_PAGE_SIZE,
        role: 'CLIENT_USER',
        isActive: false,
        search: 'a'.repeat(MAX_SEARCH_LENGTH),
      });
      return {
        data: sampleListResponse,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const result = await usersApi.listUsers(
      {
        organizationId,
        page: 2,
        limit: USERS_PAGE_SIZE,
        role: 'CLIENT_USER',
        isActive: false,
        search: longSearch,
      },
      controller.signal,
    );
    expect(result).toEqual(sampleListResponse);
  });

  it('omite filtros opcionales vacíos y corrige page inválido a 1', async () => {
    apiClient.defaults.adapter = async (config) => {
      expect(config.params).toEqual({
        organizationId,
        page: 1,
        limit: USERS_PAGE_SIZE,
      });
      return {
        data: sampleListResponse,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    await usersApi.listUsers({
      organizationId,
      page: 0,
      limit: USERS_PAGE_SIZE,
      search: '   ',
    });
  });

  it('obtiene el detalle con organizationId en query y AbortSignal', async () => {
    const controller = new AbortController();

    apiClient.defaults.adapter = async (config) => {
      expect(config.method).toBe('get');
      expect(config.url).toBe(`/users/${sampleMember.id}`);
      expect(config.params).toEqual({ organizationId });
      expect(config.signal).toBe(controller.signal);
      return {
        data: sampleMember,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const result = await usersApi.getUserMember(
      sampleMember.id,
      organizationId,
      controller.signal,
    );
    expect(result).toEqual(sampleMember);
  });

  it('actualiza la membresía enviando organizationId y delta en el body', async () => {
    const calls: Array<{
      method?: string;
      url?: string;
      data?: unknown;
      params?: unknown;
    }> = [];

    apiClient.defaults.adapter = async (config) => {
      calls.push({
        method: config.method,
        url: config.url,
        data: config.data ? JSON.parse(String(config.data)) : undefined,
        params: config.params,
      });
      return {
        data: sampleMember,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    await usersApi.updateUserMembership(sampleMember.id, {
      organizationId,
      role: 'CLIENT_USER',
      isActive: false,
    });

    expect(calls).toEqual([
      {
        method: 'patch',
        url: `/users/${sampleMember.id}/membership`,
        data: { organizationId, role: 'CLIENT_USER', isActive: false },
        params: undefined,
      },
    ]);
  });

  it('elimina el miembro con organizationId en query y sin body', async () => {
    const calls: Array<{
      method?: string;
      url?: string;
      data?: unknown;
      params?: unknown;
    }> = [];

    apiClient.defaults.adapter = async (config) => {
      calls.push({
        method: config.method,
        url: config.url,
        data: config.data,
        params: config.params,
      });
      return {
        data: undefined,
        status: 204,
        statusText: 'No Content',
        headers: {},
        config,
      };
    };

    await usersApi.deleteUser(sampleMember.id, organizationId);

    expect(calls).toEqual([
      {
        method: 'delete',
        url: `/users/${sampleMember.id}`,
        data: undefined,
        params: { organizationId },
      },
    ]);
  });

  it('propaga el ApiError normalizado por apiClient en errores 409', async () => {
    apiClient.defaults.adapter = async (config) =>
      Promise.reject({
        isAxiosError: true,
        config,
        response: {
          status: 409,
          statusText: 'Conflict',
          headers: {},
          config,
          data: {
            statusCode: 409,
            message: 'No podés modificar tu propia membresía',
          },
        },
      });

    try {
      await usersApi.updateUserMembership(sampleMember.id, {
        organizationId,
        isActive: false,
      });
      expect.unreachable('Debe rechazar con ApiError');
    } catch (error) {
      expect(isApiError(error)).toBe(true);
      if (isApiError(error)) {
        expect(error.status).toBe(409);
        expect(error.message).toBe('No podés modificar tu propia membresía');
      }
    }
  });
});
