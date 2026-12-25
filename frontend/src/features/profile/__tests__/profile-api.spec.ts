import type { InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/api/client';
import { authApi } from '@/features/auth/api/auth-api';
import type { SessionResponse } from '@/api/generated';
import { profileApi } from '../api/profile-api';
import type { ChangePasswordFormValues } from '../schemas/profile-schema';

vi.mock('@/features/auth/api/auth-api', () => ({
  authApi: {
    getMe: vi.fn(),
  },
}));

const session: SessionResponse = {
  accessToken: null,
  expiresIn: null,
  tokenType: null,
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
  organizations: [],
};

describe('profileApi', () => {
  let originalAdapter: typeof apiClient.defaults.adapter;

  beforeEach(() => {
    originalAdapter = apiClient.defaults.adapter;
    vi.clearAllMocks();
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('getProfileSession delega en authApi.getMe()', async () => {
    vi.mocked(authApi.getMe).mockResolvedValue(session);

    await expect(profileApi.getProfileSession()).resolves.toEqual(session);
    expect(authApi.getMe).toHaveBeenCalledTimes(1);
  });

  it('updateProfile hace PATCH /users/me con payload', async () => {
    let seenConfig: InternalAxiosRequestConfig | undefined;
    apiClient.defaults.adapter = async (config) => {
      seenConfig = config;
      return {
        data: {
          id: 'user-1',
          email: 'admin@nexoit.local',
          fullName: 'Nuevo Nombre',
          platformRole: null,
          updatedAt: '2026-12-19T00:00:00.000Z',
        },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const result = await profileApi.updateProfile({ fullName: 'Nuevo Nombre' });

    expect(result.fullName).toBe('Nuevo Nombre');
    expect(seenConfig?.method).toBe('patch');
    expect(seenConfig?.url).toBe('/users/me');
    expect(JSON.parse(String(seenConfig?.data))).toEqual({
      fullName: 'Nuevo Nombre',
    });
  });

  it('changePassword hace PATCH /users/me/password con payload', async () => {
    let seenConfig: InternalAxiosRequestConfig | undefined;
    apiClient.defaults.adapter = async (config) => {
      seenConfig = config;
      return {
        data: { message: 'Contraseña actualizada correctamente' },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const payload = {
      currentPassword: 'OldPassword123!',
      newPassword: 'NewPassword123!',
    };
    const result = await profileApi.changePassword(payload);

    expect(result).toEqual({ message: 'Contraseña actualizada correctamente' });
    expect(seenConfig?.method).toBe('patch');
    expect(seenConfig?.url).toBe('/users/me/password');
    expect(JSON.parse(String(seenConfig?.data))).toEqual(payload);
  });

  it('changePassword envía exclusivamente currentPassword y newPassword aunque el payload incluya confirmNewPassword', async () => {
    let seenConfig: InternalAxiosRequestConfig | undefined;
    apiClient.defaults.adapter = async (config) => {
      seenConfig = config;
      return {
        data: { message: 'Contraseña actualizada correctamente' },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const formValues: ChangePasswordFormValues = {
      currentPassword: 'OldPassword123!',
      newPassword: 'NewPassword123!',
      confirmNewPassword: 'NewPassword123!',
    };

    await profileApi.changePassword(formValues);

    expect(JSON.parse(String(seenConfig?.data))).toEqual({
      currentPassword: 'OldPassword123!',
      newPassword: 'NewPassword123!',
    });
  });
});
