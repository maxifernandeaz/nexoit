import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import {
  registerOrganizationSelectionRequiredHandler,
  registerSessionInvalidatedHandler,
} from '@/api/refresh-manager';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import { resetTenantSessionCache } from '@/lib/query-client';
import { useAuthStore } from '@/stores/auth.store';

export function SessionBridge() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    const unregisterInvalidated = registerSessionInvalidatedHandler(
      async () => {
        await resetTenantSessionCache({
          queryClient,
          applySessionTransition: () => {
            useAuthStore.getState().clearSession();
          },
        });
        navigate(ROUTE_PATHS.ROOT, { replace: true });
      },
    );

    const unregisterOrgSelection = registerOrganizationSelectionRequiredHandler(
      async (session) => {
        await resetTenantSessionCache({
          queryClient,
          applySessionTransition: () => {
            useAuthStore.getState().setSession(session);
          },
        });
      },
    );

    return () => {
      unregisterInvalidated();
      unregisterOrgSelection();
    };
  }, [navigate, queryClient]);

  return null;
}
