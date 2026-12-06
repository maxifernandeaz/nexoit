import { authClient } from '@/api/auth-client';
import { normalizeApiError } from '@/api/error-normalizer';
import type {
  LoginRequest,
  OrganizationsResponse,
  SelectOrganizationRequest,
  SessionResponse,
} from '@/api/generated';
import { runWithSessionLock } from '@/api/session-coordinator';

async function executeAuthRequest<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error: unknown) {
    return Promise.reject(normalizeApiError(error));
  }
}

export const authApi = {
  async login(payload: LoginRequest): Promise<SessionResponse> {
    return executeAuthRequest(() =>
      runWithSessionLock(async () => {
        const response = await authClient.post<SessionResponse>(
          '/auth/login',
          payload,
        );
        return response.data;
      }),
    );
  },

  async selectOrganization(organizationId: string): Promise<SessionResponse> {
    return executeAuthRequest(() =>
      runWithSessionLock(async () => {
        const body: SelectOrganizationRequest = { organizationId };
        const response = await authClient.post<SessionResponse>(
          '/auth/organizations/select',
          body,
        );
        return response.data;
      }),
    );
  },

  async logout(): Promise<void> {
    return executeAuthRequest(() =>
      runWithSessionLock(async () => {
        await authClient.post('/auth/logout');
      }),
    );
  },

  async getMe(): Promise<SessionResponse> {
    return executeAuthRequest(async () => {
      const response = await authClient.get<SessionResponse>('/auth/me');
      return response.data;
    });
  },

  async getOrganizations(): Promise<OrganizationsResponse> {
    return executeAuthRequest(async () => {
      const response = await authClient.get<OrganizationsResponse>(
        '/auth/organizations',
      );
      return response.data;
    });
  },
};
