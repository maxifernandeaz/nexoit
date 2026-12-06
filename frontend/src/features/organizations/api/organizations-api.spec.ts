import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { apiClient } from '@/api/client';
import { isApiError } from '@/api/error-normalizer';
import type {
  OrganizationListResponse,
  OrganizationResponse,
} from '@/api/generated';
import {
  MAX_SEARCH_LENGTH,
  ORGANIZATIONS_PAGE_SIZE,
  organizationsApi,
} from './organizations-api';

const sampleOrg: OrganizationResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Acme Corp',
  slug: 'acme-corp',
  type: 'CLIENT',
  status: 'ACTIVE',
  mspId: '22222222-2222-4222-8222-222222222222',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const sampleListResponse: OrganizationListResponse = {
  items: [sampleOrg],
  meta: {
    total: 1,
    page: 1,
    limit: ORGANIZATIONS_PAGE_SIZE,
    totalPages: 1,
  },
};

describe('organizationsApi', () => {
  let originalAdapter: typeof apiClient.defaults.adapter;

  beforeEach(() => {
    originalAdapter = apiClient.defaults.adapter;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('lista organizaciones normalizando search (trim + max 100), omitiendo vacíos y propagando AbortSignal', async () => {
    const controller = new AbortController();
    const longSearch = `  ${'a'.repeat(125)}  `;

    apiClient.defaults.adapter = async (config) => {
      expect(config.method).toBe('get');
      expect(config.url).toBe('/organizations');
      expect(config.signal).toBe(controller.signal);
      expect(config.params).toEqual({
        page: 2,
        limit: ORGANIZATIONS_PAGE_SIZE,
        status: 'SUSPENDED',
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

    const result = await organizationsApi.listOrganizations(
      {
        page: 2,
        limit: ORGANIZATIONS_PAGE_SIZE,
        status: 'SUSPENDED',
        search: longSearch,
      },
      controller.signal,
    );
    expect(result).toEqual(sampleListResponse);
  });

  it('omite search vacío y corrige page inválido a 1', async () => {
    apiClient.defaults.adapter = async (config) => {
      expect(config.params).toEqual({
        page: 1,
        limit: ORGANIZATIONS_PAGE_SIZE,
      });
      return {
        data: sampleListResponse,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    await organizationsApi.listOrganizations({
      page: 0,
      limit: ORGANIZATIONS_PAGE_SIZE,
      search: '   ',
    });
  });

  it('obtiene detalle, crea, actualiza, suspende, reactiva y elimina organizaciones', async () => {
    const calls: Array<{ method?: string; url?: string; data?: unknown }> = [];

    apiClient.defaults.adapter = async (config) => {
      calls.push({
        method: config.method,
        url: config.url,
        data: config.data ? JSON.parse(String(config.data)) : undefined,
      });
      return {
        data: config.method === 'delete' ? undefined : sampleOrg,
        status: config.method === 'delete' ? 204 : 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const controller = new AbortController();
    await organizationsApi.getOrganization(sampleOrg.id, controller.signal);
    await organizationsApi.createOrganization({
      name: 'Acme Corp',
      slug: 'acme-corp',
    });
    await organizationsApi.updateOrganization(sampleOrg.id, {
      name: 'Acme Renamed',
    });
    await organizationsApi.suspendOrganization(sampleOrg.id);
    await organizationsApi.reactivateOrganization(sampleOrg.id);
    await organizationsApi.deleteOrganization(sampleOrg.id);

    expect(calls).toEqual([
      { method: 'get', url: `/organizations/${sampleOrg.id}`, data: undefined },
      {
        method: 'post',
        url: '/organizations',
        data: { name: 'Acme Corp', slug: 'acme-corp' },
      },
      {
        method: 'patch',
        url: `/organizations/${sampleOrg.id}`,
        data: { name: 'Acme Renamed' },
      },
      {
        method: 'post',
        url: `/organizations/${sampleOrg.id}/suspend`,
        data: undefined,
      },
      {
        method: 'post',
        url: `/organizations/${sampleOrg.id}/reactivate`,
        data: undefined,
      },
      {
        method: 'delete',
        url: `/organizations/${sampleOrg.id}`,
        data: undefined,
      },
    ]);
  });

  it('propaga ApiError normalizado por apiClient en errores 409', async () => {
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
            message: 'El slug ya está en uso',
          },
        },
      });

    try {
      await organizationsApi.createOrganization({
        name: 'Acme Corp',
        slug: 'acme-corp',
      });
      expect.unreachable('Debe rechazar con ApiError');
    } catch (error) {
      expect(isApiError(error)).toBe(true);
      if (isApiError(error)) {
        expect(error.status).toBe(409);
        expect(error.message).toBe('El slug ya está en uso');
      }
    }
  });
});
