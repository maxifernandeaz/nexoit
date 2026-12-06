import type { ReactNode } from 'react';
import type { OrganizationOption, UserSummary } from '@/api/generated';
import type { NavItem } from '@/permissions/navigation';
import type { TenantScope } from '@/permissions/permissions';
import type { ContextBannerState } from '@/stores/ui.store';
import { AppSidebar } from './app-sidebar';
import { AppTopbar } from './app-topbar';
import { ContextBanner } from './context-banner';

interface AppShellProps {
  navItems: NavItem[];
  scope: TenantScope;
  activeOrganization: OrganizationOption | null;
  user: UserSummary | null;
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  contextBanner: ContextBannerState | null;
  onToggleSidebarCollapsed: () => void;
  onMobileNavOpenChange: (open: boolean) => void;
  children: ReactNode;
}

export function AppShell({
  navItems,
  scope,
  activeOrganization,
  user,
  sidebarCollapsed,
  mobileNavOpen,
  contextBanner,
  onToggleSidebarCollapsed,
  onMobileNavOpenChange,
  children,
}: AppShellProps) {
  return (
    <div className="flex min-h-screen bg-bg-canvas text-text-primary">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-md"
      >
        Saltar al contenido principal
      </a>

      <AppSidebar
        items={navItems}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileNavOpen}
        onMobileOpenChange={onMobileNavOpenChange}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <AppTopbar
          scope={scope}
          activeOrganization={activeOrganization}
          user={user}
          sidebarCollapsed={sidebarCollapsed}
          mobileNavOpen={mobileNavOpen}
          onToggleSidebarCollapsed={onToggleSidebarCollapsed}
          onMobileNavOpenChange={onMobileNavOpenChange}
        />

        <ContextBanner banner={contextBanner} />

        <main
          id="main-content"
          tabIndex={-1}
          className="min-w-0 flex-1 p-4 md:p-6"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
