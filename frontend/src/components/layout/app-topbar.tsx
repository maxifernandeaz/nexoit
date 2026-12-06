import {
  ChevronDown,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  User,
} from 'lucide-react';
import { Link } from 'react-router';
import type { OrganizationOption, UserSummary } from '@/api/generated';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { TenantScope } from '@/permissions/permissions';
import { OrgSwitcher } from './org-switcher';

interface AppTopbarProps {
  scope: TenantScope;
  activeOrganization: OrganizationOption | null;
  organizations?: OrganizationOption[];
  isSwitchingOrganization?: boolean;
  onSelectOrganization?: (organizationId: string) => void;
  user: UserSummary | null;
  isLoggingOut?: boolean;
  onLogout?: () => void;
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  onToggleSidebarCollapsed: () => void;
  onMobileNavOpenChange: (open: boolean) => void;
}

export function AppTopbar({
  scope,
  activeOrganization,
  organizations = [],
  isSwitchingOrganization = false,
  onSelectOrganization,
  user,
  isLoggingOut = false,
  onLogout,
  sidebarCollapsed,
  mobileNavOpen,
  onToggleSidebarCollapsed,
  onMobileNavOpenChange,
}: AppTopbarProps) {
  const roleLabel =
    activeOrganization?.role ?? user?.platformRole ?? 'Sin sesión activa';

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border bg-bg-surface px-4">
      <div className="flex min-w-0 items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="md:hidden"
          aria-label="Abrir menú de navegación"
          aria-expanded={mobileNavOpen}
          onClick={() => onMobileNavOpenChange(true)}
        >
          <Menu className="size-5" aria-hidden="true" />
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="hidden md:inline-flex"
          aria-label={
            sidebarCollapsed
              ? 'Expandir barra lateral'
              : 'Colapsar barra lateral'
          }
          aria-expanded={!sidebarCollapsed}
          onClick={onToggleSidebarCollapsed}
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="size-4" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="size-4" aria-hidden="true" />
          )}
        </Button>

        <OrgSwitcher
          scope={scope}
          activeOrganization={activeOrganization}
          organizations={organizations}
          isSwitching={isSwitchingOrganization}
          onSelectOrganization={onSelectOrganization}
        />
      </div>

      <div className="flex items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Menú de usuario"
              className="gap-2"
            >
              <User className="size-4" aria-hidden="true" />
              <span className="hidden max-w-[160px] truncate sm:inline">
                {user?.fullName ?? 'Cuenta'}
              </span>
              <ChevronDown className="size-3.5 opacity-70" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="font-normal">
              <div className="flex flex-col space-y-1">
                <p className="text-sm leading-none font-medium text-text-primary">
                  {user?.fullName ?? 'Sesión no iniciada'}
                </p>
                <p className="truncate text-xs text-text-secondary">
                  {user?.email ?? 'Autenticación en SPEC 12'}
                </p>
                <p className="font-code text-xs text-text-secondary">
                  {roleLabel}
                </p>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/profile">Mi perfil</Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={isLoggingOut}
              onSelect={() => onLogout?.()}
              className="text-status-danger-text focus:text-status-danger-text"
            >
              <LogOut className="size-4" aria-hidden="true" />
              {isLoggingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
