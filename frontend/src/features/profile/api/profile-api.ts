import { apiClient } from '@/api/client';
import type {
  ChangePasswordRequest,
  SessionResponse,
  UpdateProfileRequest,
  UpdateProfileResponse,
} from '@/api/generated';
import { authApi } from '@/features/auth/api/auth-api';

export interface ChangePasswordResponse {
  message: string;
}

export const profileApi = {
  async getProfileSession(): Promise<SessionResponse> {
    return authApi.getMe();
  },

  async updateProfile(
    payload: UpdateProfileRequest,
  ): Promise<UpdateProfileResponse> {
    const response = await apiClient.patch<UpdateProfileResponse>(
      '/users/me',
      payload,
    );
    return response.data;
  },

  async changePassword(
    payload: ChangePasswordRequest,
  ): Promise<ChangePasswordResponse> {
    const response = await apiClient.patch<ChangePasswordResponse>(
      '/users/me/password',
      {
        currentPassword: payload.currentPassword,
        newPassword: payload.newPassword,
      },
    );
    return response.data;
  },
};
