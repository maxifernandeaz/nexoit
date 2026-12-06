import { Check, ChevronsUpDown, Loader2 } from 'lucide-react';
import type { OrganizationOption } from '@/api/generated';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatOrganizationRole } from '@/features/auth/components/org-selector-list';
import type { TenantScope } from '@/permissions/permissions';
import { ScopeBadge } from './scope-badge';

export interface OrgSwitcherProps {
  scope: TenantScope;
  activeOrganization: OrganizationOption | null;
  organizations?: OrganizationOption[];
  isSwitching?: boolean;
  onSelectOrganization?: (organizationId: string) => void;
}

export function OrgSwitcher({
  scope,
  activeOrganization,
  organizations = [],
  isSwitching = false,
  onSelectOrganization,
}: OrgSwitcherProps) {
  const organizationLabel =
    scope === 'PLATFORM'
      ? 'Administración de Plataforma'
      : (activeOrganization?.name ?? 'Sin organización activa');

  const isInteractive =
    scope !== 'PLATFORM' &&
    organizations.length > 1 &&
    typeof onSelectOrganization === 'function';

  if (!isInteractive) {
    return (
      <div
        aria-label="Contexto de organización"
        className="flex min-w-0 items-center gap-2"
      >
        <ScopeBadge scope={scope} />
        <span className="truncate text-sm font-medium text-text-primary">
          {organizationLabel}
        </span>
      </div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isSwitching}
          aria-label="Cambiar organización activa"
          className="h-9 max-w-[280px] gap-2 px-2.5"
        >
          <ScopeBadge scope={scope} />
          <span className="truncate text-sm font-medium text-text-primary">
            {organizationLabel}
          </span>
          {isSwitching ? (
            <Loader2
              className="size-3.5 shrink-0 animate-spin text-text-secondary"
              aria-hidden="true"
            />
          ) : (
            <ChevronsUpDown
              className="size-3.5 shrink-0 text-text-secondary"
              aria-hidden="true"
            />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-xs font-medium text-text-secondary">
          Organizaciones disponibles
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {organizations.map((org) => {
          const isCurrent = activeOrganization?.id === org.id;

          return (
            <DropdownMenuItem
              key={org.id}
              disabled={isCurrent || isSwitching}
              aria-current={isCurrent ? 'true' : undefined}
              onSelect={() => {
                if (!isCurrent) {
                  onSelectOrganization(org.id);
                }
              }}
              className="flex items-center justify-between gap-2 py-2"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center gap-1.5">
                  <ScopeBadge scope={org.type} />
                  <span className="truncate text-sm font-medium text-text-primary">
                    {org.name}
                  </span>
                </div>
                <span className="text-xs text-text-secondary">
                  {formatOrganizationRole(org.role)}
                </span>
              </div>
              {isCurrent ? (
                <Check
                  className="size-4 shrink-0 text-[#2563eb]"
                  aria-hidden="true"
                />
              ) : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
