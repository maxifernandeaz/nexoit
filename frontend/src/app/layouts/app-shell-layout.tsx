import { Outlet } from 'react-router';
import { AppShell } from '@/components/layout/app-shell';
import { ErrorBoundary } from '@/components/shared/error-boundary';
import { getVisibleNavigation, NAV_ITEMS } from '@/permissions/navigation';
import { buildPermissionContext } from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';

export function AppShellLayout() {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const sidebarCollapsed = useUiStore((state) => state.sidebarCollapsed);
  const mobileNavOpen = useUiStore((state) => state.mobileNavOpen);
  const contextBanner = useUiStore((state) => state.contextBanner);
  const toggleSidebarCollapsed = useUiStore(
    (state) => state.toggleSidebarCollapsed,
  );
  const setMobileNavOpen = useUiStore((state) => state.setMobileNavOpen);

  const permissionContext = buildPermissionContext({
    status,
    user,
    activeOrganization,
  });

  const navItems =
    status === 'authenticated'
      ? getVisibleNavigation(permissionContext)
      : [...NAV_ITEMS];

  return (
    <AppShell
      navItems={navItems}
      scope={permissionContext.scope}
      activeOrganization={activeOrganization}
      user={user}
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
