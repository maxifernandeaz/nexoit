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

  const executeBootstrap = useCallback(() => {
    if (useAuthStore.getState().status !== 'unknown') {
      return;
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
  }, []);

  useEffect(() => {
    if (status === 'unknown') {
      executeBootstrap();
    }
  }, [executeBootstrap, status]);

  const retry = useCallback(() => {
    if (useAuthStore.getState().status !== 'unknown') {
      return;
    }
    setIsRetrying(true);
    setBootstrapError(null);
    executeBootstrap();
  }, [executeBootstrap]);

  return {
    status,
    bootstrapError,
    isRetrying,
    retry,
  };
}
