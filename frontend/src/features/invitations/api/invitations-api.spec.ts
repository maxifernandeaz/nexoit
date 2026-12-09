import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { apiClient } from '@/api/client';
import { isApiError } from '@/api/error-normalizer';
import type {
  CreateInvitationResponse,
  InvitationListResponse,
  InvitationResponse,
} from '@/api/generated';
import { INVITATIONS_PAGE_SIZE, invitationsApi } from './invitations-api';

const organizationId = '22222222-2222-4222-8222-222222222222';
const invitationId = '44444444-4444-4444-8444-444444444444';

const sampleInvitation: InvitationResponse = {
  id: invitationId,
  email: 'nueva.persona@acme.com',
  organizationId,
  role: 'CLIENT_USER',
  invitedById: '55555555-5555-4555-8555-555555555555',
  expiresAt: '2026-12-15T10:00:00.000Z',
  acceptedAt: null,
  revokedAt: null,
  status: 'PENDING',
  createdAt: '2026-12-01T10:00:00.000Z',
};

const sampleCreateResponse: CreateInvitationResponse = {
  ...sampleInvitation,
  invitationToken: 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE',
};

const sampleListResponse: InvitationListResponse = {
  items: [sampleInvitation],
  meta: {
    total: 1,
    page: 1,
    limit: INVITATIONS_PAGE_SIZE,
    totalPages: 1,
  },
};

describe('invitationsApi', () => {
  let originalAdapter: typeof apiClient.defaults.adapter;

  beforeEach(() => {
    originalAdapter = apiClient.defaults.adapter;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('lista invitaciones propagando organización, filtro de estado, paginación y AbortSignal', async () => {
    const controller = new AbortController();

    apiClient.defaults.adapter = async (config) => {
      expect(config.method).toBe('get');
      expect(config.url).toBe('/invitations');
      expect(config.signal).toBe(controller.signal);
      expect(config.params).toEqual({
        organizationId,
        page: 2,
        limit: INVITATIONS_PAGE_SIZE,
        status: 'PENDING',
      });
      return {
        data: sampleListResponse,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const result = await invitationsApi.listInvitations(
      {
        organizationId,
        page: 2,
        limit: INVITATIONS_PAGE_SIZE,
        status: 'PENDING',
      },
      controller.signal,
    );
    expect(result).toEqual(sampleListResponse);
  });

  it('omite el filtro de estado y corrige page inválido a 1', async () => {
    apiClient.defaults.adapter = async (config) => {
      expect(config.params).toEqual({
        organizationId,
        page: 1,
        limit: INVITATIONS_PAGE_SIZE,
      });
      return {
        data: sampleListResponse,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    await invitationsApi.listInvitations({
      organizationId,
      page: 0,
      limit: INVITATIONS_PAGE_SIZE,
    });
  });

  it('crea la invitación normalizando el email y enviando organizationId y rol en el body', async () => {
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
        data: sampleCreateResponse,
        status: 201,
        statusText: 'Created',
        headers: {},
        config,
      };
    };

    const result = await invitationsApi.createInvitation({
      organizationId,
      email: '  Nueva.Persona@Acme.com  ',
      role: 'CLIENT_USER',
    });

    expect(result).toEqual(sampleCreateResponse);
    expect(calls).toEqual([
      {
        method: 'post',
        url: '/invitations',
        data: {
          organizationId,
          email: 'nueva.persona@acme.com',
          role: 'CLIENT_USER',
        },
        params: undefined,
      },
    ]);
  });

  it('revoca sin organizationId ni body y consume el InvitationResponse 200', async () => {
    const calls: Array<{
      method?: string;
      url?: string;
      data?: unknown;
      params?: unknown;
    }> = [];
    const revokedInvitation: InvitationResponse = {
      ...sampleInvitation,
      status: 'REVOKED',
      revokedAt: null,
    };

    apiClient.defaults.adapter = async (config) => {
      calls.push({
        method: config.method,
        url: config.url,
        data: config.data,
        params: config.params,
      });
      return {
        data: revokedInvitation,
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const result = await invitationsApi.revokeInvitation(invitationId);

    expect(result).toEqual(revokedInvitation);
    expect(calls).toEqual([
      {
        method: 'delete',
        url: `/invitations/${invitationId}`,
        data: undefined,
        params: undefined,
      },
    ]);
  });

  it('trata como éxito la idempotencia de una invitación ya revocada', async () => {
    const alreadyRevoked: InvitationResponse = {
      ...sampleInvitation,
      status: 'REVOKED',
      revokedAt: null,
    };

    apiClient.defaults.adapter = async (config) => ({
      data: alreadyRevoked,
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    });

    await expect(
      invitationsApi.revokeInvitation(invitationId),
    ).resolves.toEqual(alreadyRevoked);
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
            message: 'La invitación ya fue aceptada',
          },
        },
      });

    try {
      await invitationsApi.revokeInvitation(invitationId);
      expect.unreachable('Debe rechazar con ApiError');
    } catch (error) {
      expect(isApiError(error)).toBe(true);
      if (isApiError(error)) {
        expect(error.status).toBe(409);
        expect(error.message).toBe('La invitación ya fue aceptada');
      }
    }
  });
});
