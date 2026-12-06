import { QueryClient } from '@tanstack/react-query';
import { normalizeApiError } from '@/api/error-normalizer';
import { useAuthStore } from '@/stores/auth.store';

export function shouldRetryQuery(
  failureCount: number,
  error: unknown,
): boolean {
  const apiError = normalizeApiError(error);

  if (apiError.isAborted) {
    return false;
  }

  if (
    apiError.status !== null &&
    apiError.status >= 400 &&
    apiError.status < 500
  ) {
    return false;
  }

  if (
    apiError.isNetworkError ||
    (apiError.status !== null && apiError.status >= 500)
  ) {
    return failureCount < 1;
  }

  return false;
}

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetryQuery,
        refetchOnWindowFocus: false,
      },
      mutations: {
        retry: 0,
      },
    },
  });
}

export const queryClient = createAppQueryClient();

export async function resetTenantSessionCache(options: {
  queryClient: QueryClient;
  applySessionTransition: () => void | Promise<void>;
}): Promise<void> {
  const authStore = useAuthStore.getState();
  authStore.setTransitioningContext(true);
  authStore.bumpSessionEpoch();

  try {
    await options.queryClient.cancelQueries();
    await options.applySessionTransition();
  } finally {
    try {
      options.queryClient.clear();
    } finally {
      useAuthStore.getState().setTransitioningContext(false);
    }
  }
}
