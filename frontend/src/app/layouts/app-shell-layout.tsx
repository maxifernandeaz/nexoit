import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import { publishAuthEvent } from '@/api/session-coordinator';
import {
  getDefaultRouteForSession,
  getResourceForPath,
} from '@/app/router/route-access';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import { AppShell } from '@/components/layout/app-shell';
import { ErrorBoundary } from '@/components/shared/error-boundary';
import { authApi } from '@/features/auth/api/auth-api';
import { useLogout } from '@/features/auth/hooks/use-logout';
import { resetTenantSessionCache } from '@/lib/query-client';
import { getVisibleNavigation } from '@/permissions/navigation';
import { buildPermissionContext, can } from '@/permissions/permissions';
import { isCurrentSessionEpoch, useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';

export function AppShellLayout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();

  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);
  const organizations = useAuthStore((state) => state.organizations);

  const sidebarCollapsed = useUiStore((state) => state.sidebarCollapsed);
  const mobileNavOpen = useUiStore((state) => state.mobileNavOpen);
  const contextBanner = useUiStore((state) => state.contextBanner);
  const toggleSidebarCollapsed = useUiStore(
    (state) => state.toggleSidebarCollapsed,
  );
  const setMobileNavOpen = useUiStore((state) => state.setMobileNavOpen);

  const { logout, isLoggingOut } = useLogout();
  const [isSwitchingOrganization, setIsSwitchingOrganization] = useState(false);

  const handleSelectOrganization = async (targetOrganizationId: string) => {
    if (
      isSwitchingOrganization ||
      isLoggingOut ||
      activeOrganization?.id === targetOrganizationId
    ) {
      return;
    }

    const capturedEpoch = useAuthStore.getState().sessionEpoch;
    setIsSwitchingOrganization(true);

    try {
      const nextSession =
        await authApi.selectOrganization(targetOrganizationId);

      if (!isCurrentSessionEpoch(capturedEpoch)) {
        return;
      }

      await resetTenantSessionCache({
        queryClient,
        applySessionTransition: () => {
          useAuthStore.getState().setSession(nextSession);
          useUiStore.getState().setContextBanner(null);
        },
      });

      publishAuthEvent({
        type: 'ORGANIZATION_CHANGED',
        userId: nextSession.user.id,
        organizationId:
          nextSession.activeOrganization?.id ?? targetOrganizationId,
      });

      const newCtx = buildPermissionContext(useAuthStore.getState());
      const currentResource = getResourceForPath(location.pathname);

      if (
        currentResource !== null &&
        currentResource !== 'profile' &&
        !can(newCtx, currentResource, 'read')
      ) {
        navigate(getDefaultRouteForSession(newCtx), { replace: true });
      }
    } catch (error: unknown) {
      if (isApiError(error) && error.status === 401) {
        await resetTenantSessionCache({
          queryClient,
          applySessionTransition: () => {
            useAuthStore.getState().clearSession();
            useUiStore.getState().setContextBanner(null);
          },
        });
        publishAuthEvent({ type: 'SESSION_INVALIDATED' });
        navigate(ROUTE_PATHS.LOGIN, { replace: true });
        return;
      }

      if (isApiError(error) && error.status === 404) {
        toast.error(error.message || 'Organización no encontrada');
        try {
          const refreshed = await authApi.getOrganizations();
          useAuthStore.setState({ organizations: refreshed.organizations });
        } catch {
          // Conserva la lista actual si falla la recarga
        }
        return;
      }

      if (isApiError(error)) {
        toast.error(error.message);
        return;
      }

      toast.error(
        'No pudimos cambiar de organización. Intentá nuevamente.',
      );
    } finally {
      setIsSwitchingOrganization(false);
    }
  };

  const permissionContext = buildPermissionContext({
    status,
    user,
    activeOrganization,
  });

  const navItems =
    status === 'authenticated' ? getVisibleNavigation(permissionContext) : [];

  return (
    <AppShell
      navItems={navItems}
      scope={permissionContext.scope}
      activeOrganization={activeOrganization}
      organizations={organizations}
      isSwitchingOrganization={isSwitchingOrganization}
      onSelectOrganization={(orgId) => void handleSelectOrganization(orgId)}
      user={user}
      isLoggingOut={isLoggingOut}
      onLogout={() => void logout()}
      sidebarCollapsed={sidebarCollapsed}
      mobileNavOpen={mobileNavOpen}
      contextBanner={contextBanner}
      onToggleSidebarCollapsed={toggleSidebarCollapsed}
      onMobileNavOpenChange={setMobileNavOpen}
    >
      <ErrorBoundary>
        <Outlet />
      </ErrorBoundary>
    </AppShell>
  );
}
