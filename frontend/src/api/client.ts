import axios, { type InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '@/stores/auth.store';
import { normalizeApiError } from './error-normalizer';
import { refreshSession } from './refresh-manager';

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

function isAuthEndpoint(url: string | undefined): boolean {
  if (!url) {
    return false;
  }
  const withoutQuery = url.split('?')[0] ?? '';
  const normalized = withoutQuery.startsWith('/')
    ? withoutQuery
    : `/${withoutQuery}`;
  return normalized === '/auth' || normalized.startsWith('/auth/');
}

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api',
  withCredentials: true,
  timeout: 15_000,
});

apiClient.interceptors.request.use((config) => {
  const rawToken = useAuthStore.getState().accessToken;
  // Normaliza con trim() para evitar enviar tokens compuestos solo por espacios o con espacios accidentales.
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (token.length > 0) {
    config.headers.set('Authorization', `Bearer ${token}`);
  } else {
    config.headers.delete('Authorization');
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    const apiError = normalizeApiError(error);

    if (apiError.isAborted) {
      return Promise.reject(apiError);
    }

    if (axios.isAxiosError(error) && error.response?.status === 401) {
      const originalConfig = error.config as RetryableRequestConfig | undefined;

      if (
        originalConfig &&
        !originalConfig._retry &&
        !isAuthEndpoint(originalConfig.url)
      ) {
        originalConfig._retry = true;

        try {
          const session = await refreshSession();

          if (
            session.requiresOrganizationSelection ||
            session.accessToken === null
          ) {
            return Promise.reject(apiError);
          }

          originalConfig.headers.set(
            'Authorization',
            `Bearer ${session.accessToken}`,
          );
          return await apiClient(originalConfig);
        } catch (refreshError) {
          return Promise.reject(normalizeApiError(refreshError));
        }
      }
    }

    return Promise.reject(apiError);
  },
);
