import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { matchPath, useLocation, useNavigate } from 'react-router';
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
  const pathnameRef = useRef(location.pathname);

  useEffect(() => {
    pathnameRef.current = location.pathname;
  }, [location.pathname]);

  useEffect(() => {
    const reconcileNavigationAfterRefresh = () => {
      const authState = useAuthStore.getState();
      const currentPath = pathnameRef.current;
      const isInvitationAcceptRoute =
        matchPath(ROUTE_PATHS.INVITATIONS_ACCEPT, currentPath) !== null;

      if (authState.status === 'pending_organization') {
        if (
          currentPath !== ROUTE_PATHS.SELECT_ORGANIZATION &&
          !isInvitationAcceptRoute
        ) {
          navigate(ROUTE_PATHS.SELECT_ORGANIZATION, { replace: true });
        }
        return;
      }

      if (authState.status !== 'authenticated') {
        return;
      }

      const nextCtx = buildPermissionContext(authState);
      const resource = getResourceForPath(currentPath);

      if (
        currentPath === ROUTE_PATHS.LOGIN ||
        currentPath === ROUTE_PATHS.SELECT_ORGANIZATION ||
        (resource !== null && !can(nextCtx, resource, 'read'))
      ) {
        navigate(getDefaultRouteForSession(nextCtx), { replace: true });
      }
    };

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

        if (
          !duringBootstrap &&
          matchPath(ROUTE_PATHS.INVITATIONS_ACCEPT, pathnameRef.current) ===
            null
        ) {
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
          if (
            matchPath(ROUTE_PATHS.INVITATIONS_ACCEPT, pathnameRef.current) ===
            null
          ) {
            navigate(ROUTE_PATHS.LOGIN, { replace: true });
          }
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
            reconcileNavigationAfterRefresh();
          })
          .catch(() => {
            // Si refreshSession() falla con 401, el handler de invalidación limpia y redirige a /login.
          });
        return;
      }

      if (event.type === 'SESSION_ESTABLISHED') {
        if (isBootstrapInProgress() || currentStatus === 'unknown') {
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
            reconcileNavigationAfterRefresh();
          })
          .catch(() => {
            // Error transitorio: preserva estado coherente sin expulsar al usuario; 401 ya dispara invalidación.
          });
      }
    });

    return () => {
      unregisterInvalidated();
      unregisterOrgSelection();
      unsubscribeBroadcast();
    };
  }, [navigate, queryClient]);

  return null;
}
