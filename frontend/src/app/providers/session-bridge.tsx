import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router';
import {
  refreshSession,
  registerOrganizationSelectionRequiredHandler,
  registerSessionInvalidatedHandler,
} from '@/api/refresh-manager';
import { subscribeAuthEvents } from '@/api/session-coordinator';
import {
  getDefaultRouteForSession,
  getResourceForPath,
} from '@/app/router/route-access';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import { isBootstrapInProgress } from '@/features/auth/hooks/use-bootstrap-session';
import { resetTenantSessionCache } from '@/lib/query-client';
import { buildPermissionContext, can } from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';

export function SessionBridge() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const unregisterInvalidated = registerSessionInvalidatedHandler(
      async () => {
        const duringBootstrap = isBootstrapInProgress();
        await resetTenantSessionCache({
          queryClient,
          applySessionTransition: () => {
            useAuthStore.getState().clearSession();
            useUiStore.getState().setContextBanner(null);
          },
        });

        if (!duringBootstrap) {
          navigate(ROUTE_PATHS.LOGIN, { replace: true });
        }
      },
    );

    const unregisterOrgSelection = registerOrganizationSelectionRequiredHandler(
      async (session) => {
        await resetTenantSessionCache({
          queryClient,
          applySessionTransition: () => {
            useAuthStore.getState().setSession(session);
            useUiStore.getState().setContextBanner(null);
          },
        });
      },
    );

    const unsubscribeBroadcast = subscribeAuthEvents((event) => {
      const currentStatus = useAuthStore.getState().status;

      if (event.type === 'LOGOUT' || event.type === 'SESSION_INVALIDATED') {
        if (currentStatus === 'unauthenticated') {
          return;
        }

        void resetTenantSessionCache({
          queryClient,
          applySessionTransition: () => {
            useAuthStore.getState().clearSession();
            useUiStore.getState().setContextBanner(null);
          },
        }).then(() => {
          navigate(ROUTE_PATHS.LOGIN, { replace: true });
        });
        return;
      }

      if (event.type === 'ORGANIZATION_CHANGED') {
        if (
          currentStatus !== 'authenticated' &&
          currentStatus !== 'pending_organization'
        ) {
          return;
        }

        void resetTenantSessionCache({
          queryClient,
          applySessionTransition: async () => {
            useUiStore.getState().setContextBanner(null);
            await refreshSession();
          },
        })
          .then(() => {
            const authState = useAuthStore.getState();
            const nextCtx = buildPermissionContext(authState);
            const currentPath = location.pathname;
            const resource = getResourceForPath(currentPath);

            if (
              currentPath === ROUTE_PATHS.LOGIN ||
              currentPath === ROUTE_PATHS.SELECT_ORGANIZATION ||
              (resource !== null && !can(nextCtx, resource, 'read'))
            ) {
              navigate(getDefaultRouteForSession(nextCtx), { replace: true });
            }
          })
          .catch(() => {
            // Si refreshSession() falla con 401, el handler de invalidación limpia y redirige a /login.
          });
        return;
      }

      if (event.type === 'SESSION_ESTABLISHED') {
        if (
          currentStatus === 'unauthenticated' ||
          currentStatus === 'pending_organization'
        ) {
          void refreshSession().catch(() => {
            // Silencioso: el estado permanece consistente ante errores transitorios.
          });
        }
      }
    });

    return () => {
      unregisterInvalidated();
      unregisterOrgSelection();
      unsubscribeBroadcast();
    };
  }, [location.pathname, navigate, queryClient]);

  return null;
}
