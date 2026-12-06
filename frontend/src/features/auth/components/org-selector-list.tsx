import { useMemo, useState } from 'react';
import { Building2, ChevronRight, Loader2, Search } from 'lucide-react';
import type { OrganizationOption, Role } from '@/api/generated';
import { ScopeBadge } from '@/components/layout/scope-badge';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const ROLE_LABELS: Record<Role, string> = {
  PLATFORM_ADMIN: 'Administrador de Plataforma',
  MSP_ADMIN: 'Administrador MSP',
  MSP_TECHNICIAN: 'Técnico MSP',
  CLIENT_ADMIN: 'Administrador Cliente',
  CLIENT_USER: 'Usuario Cliente',
};

export function formatOrganizationRole(role: Role): string {
  return ROLE_LABELS[role] ?? role;
}

export interface OrgSelectorListProps {
  organizations: OrganizationOption[];
  selectedOrganizationId: string | null;
  isSelecting: boolean;
  onSelect: (organizationId: string) => void;
}

export function OrgSelectorList({
  organizations,
  selectedOrganizationId,
  isSelecting,
  onSelect,
}: OrgSelectorListProps) {
  const [searchTerm, setSearchTerm] = useState('');

  const showSearch = organizations.length > 1;

  const filteredOrganizations = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) {
      return organizations;
    }

    return organizations.filter(
      (org) =>
        org.name.toLowerCase().includes(query) ||
        org.slug.toLowerCase().includes(query),
    );
  }, [organizations, searchTerm]);

  return (
    <div className="space-y-4">
      {showSearch ? (
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-secondary"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Buscar organización..."
            aria-label="Buscar organización"
            disabled={isSelecting}
            className="h-10 pl-9"
          />
        </div>
      ) : null}

      {organizations.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-bg-subtle/50 px-4 py-8 text-center text-sm text-text-secondary">
          No tenés organizaciones disponibles para seleccionar.
        </div>
      ) : filteredOrganizations.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-bg-subtle/50 px-4 py-8 text-center text-sm text-text-secondary">
          No encontramos organizaciones que coincidan con &ldquo;{searchTerm}
          &rdquo;.
        </div>
      ) : (
        <ul className="space-y-2.5" aria-label="Organizaciones disponibles">
          {filteredOrganizations.map((org) => {
            const isCurrentTarget =
              isSelecting && selectedOrganizationId === org.id;

            return (
              <li key={org.id}>
                <button
                  type="button"
                  disabled={isSelecting}
                  onClick={() => onSelect(org.id)}
                  aria-busy={isCurrentTarget}
                  className={cn(
                    'group flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-bg-surface px-4 py-3.5 text-left transition-colors',
                    'hover:border-[#2563eb]/60 hover:bg-bg-subtle/60',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    'disabled:cursor-not-allowed disabled:opacity-60',
                    isCurrentTarget && 'border-[#2563eb] bg-bg-subtle/80',
                  )}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-bg-subtle text-text-secondary group-hover:text-text-primary">
                      <Building2 className="size-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-semibold text-text-primary">
                          {org.name}
                        </span>
                        <ScopeBadge scope={org.type} />
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                        <span className="font-mono text-text-secondary">
                          {org.slug}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatOrganizationRole(org.role)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-text-secondary group-hover:text-text-primary">
                    {isCurrentTarget ? (
                      <Loader2
                        className="size-4 animate-spin text-[#2563eb]"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronRight className="size-4" aria-hidden="true" />
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
