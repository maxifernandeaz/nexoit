import { authClient } from '@/api/auth-client';
import { normalizeApiError } from '@/api/error-normalizer';
import type {
  LoginRequest,
  OrganizationsResponse,
  SelectOrganizationRequest,
  SessionResponse,
} from '@/api/generated';
import { runWithSessionLock } from '@/api/session-coordinator';

export const authApi = {
  async login(payload: LoginRequest): Promise<SessionResponse> {
    return runWithSessionLock(async () => {
      try {
        const response = await authClient.post<SessionResponse>(
          '/auth/login',
          payload,
        );
        return response.data;
      } catch (error: unknown) {
        return Promise.reject(normalizeApiError(error));
      }
    });
  },

  async selectOrganization(organizationId: string): Promise<SessionResponse> {
    return runWithSessionLock(async () => {
      try {
        const body: SelectOrganizationRequest = { organizationId };
        const response = await authClient.post<SessionResponse>(
          '/auth/organizations/select',
          body,
        );
        return response.data;
      } catch (error: unknown) {
        return Promise.reject(normalizeApiError(error));
      }
    });
  },

  async logout(): Promise<void> {
    return runWithSessionLock(async () => {
      try {
        await authClient.post('/auth/logout');
      } catch (error: unknown) {
        return Promise.reject(normalizeApiError(error));
      }
    });
  },

  async getMe(): Promise<SessionResponse> {
    try {
      const response = await authClient.get<SessionResponse>('/auth/me');
      return response.data;
    } catch (error: unknown) {
      return Promise.reject(normalizeApiError(error));
    }
  },

  async getOrganizations(): Promise<OrganizationsResponse> {
    try {
      const response = await authClient.get<OrganizationsResponse>(
        '/auth/organizations',
      );
      return response.data;
    } catch (error: unknown) {
      return Promise.reject(normalizeApiError(error));
    }
  },
};
