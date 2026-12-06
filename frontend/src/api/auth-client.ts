import axios from 'axios';
import { normalizeApiError } from './error-normalizer';

const CSRF_PROTECTED_POST_PATHS = new Set([
  '/auth/refresh',
  '/auth/organizations/select',
  '/auth/logout',
]);

function normalizeAuthPath(url: string | undefined): string {
  if (!url) {
    return '';
  }
  const withoutQuery = url.split('?')[0] ?? '';
  const trimmed = withoutQuery.replace(/\/+$/, '');
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export const authClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api',
  withCredentials: true,
  timeout: 15_000,
});

authClient.interceptors.request.use((config) => {
  const method = (config.method ?? 'get').toUpperCase();
  const path = normalizeAuthPath(config.url);

  if (method === 'POST' && CSRF_PROTECTED_POST_PATHS.has(path)) {
    config.headers.set('X-CSRF-Protection', '1');
  }

  return config;
});

authClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => Promise.reject(normalizeApiError(error)),
);
