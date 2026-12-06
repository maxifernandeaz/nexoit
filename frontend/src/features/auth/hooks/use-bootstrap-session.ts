import { useCallback, useEffect, useState } from 'react';
import { normalizeApiError, type ApiError } from '@/api/error-normalizer';
import { refreshSession } from '@/api/refresh-manager';
import { useAuthStore } from '@/stores/auth.store';

let activeBootstrapPromise: Promise<void> | null = null;
let bootstrapInProgress = false;

export function isBootstrapInProgress(): boolean {
  return bootstrapInProgress;
}

export function useBootstrapSession() {
  const status = useAuthStore((state) => state.status);
  const [bootstrapError, setBootstrapError] = useState<ApiError | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);

  const runBootstrap = useCallback(async (manualRetry: boolean) => {
    if (useAuthStore.getState().status !== 'unknown') {
      return;
    }

    if (manualRetry) {
      setIsRetrying(true);
      setBootstrapError(null);
    }

    if (activeBootstrapPromise === null) {
      bootstrapInProgress = true;
      activeBootstrapPromise = refreshSession()
        .then(() => {
          setBootstrapError(null);
        })
        .catch((error: unknown) => {
          const apiError = normalizeApiError(error);
          if (apiError.status === 401) {
            setBootstrapError(null);
            return;
          }
          setBootstrapError(apiError);
        })
        .finally(() => {
          bootstrapInProgress = false;
          activeBootstrapPromise = null;
          setIsRetrying(false);
        });
    }

    await activeBootstrapPromise;
  }, []);

  useEffect(() => {
    if (status === 'unknown') {
      void runBootstrap(false);
    }
  }, [runBootstrap, status]);

  const retry = useCallback(() => {
    void runBootstrap(true);
  }, [runBootstrap]);

  return {
    status,
    bootstrapError,
    isRetrying,
    retry,
  };
}
