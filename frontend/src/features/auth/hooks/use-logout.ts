import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { publishAuthEvent } from '@/api/session-coordinator';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import { authApi } from '@/features/auth/api/auth-api';
import { resetTenantSessionCache } from '@/lib/query-client';
import { useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';

export function useLogout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const inFlightRef = useRef(false);

  const logout = useCallback(async () => {
    if (inFlightRef.current) {
      return;
    }

    inFlightRef.current = true;
    setIsLoggingOut(true);

    try {
      await authApi.logout();
    } catch {
      // Best-effort: el bloque finally garantiza salida local incluso ante error de red, 5xx o timeout de lock
    } finally {
      await resetTenantSessionCache({
        queryClient,
        applySessionTransition: () => {
          useAuthStore.getState().clearSession();
          useUiStore.getState().setContextBanner(null);
        },
      });
      publishAuthEvent({ type: 'LOGOUT' });
      inFlightRef.current = false;
      setIsLoggingOut(false);
      navigate(ROUTE_PATHS.LOGIN, { replace: true });
    }
  }, [navigate, queryClient]);

  return {
    logout,
    isLoggingOut,
  };
}
