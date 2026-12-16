import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { SearchIcon } from 'lucide-react';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import type { MembershipRole } from '@/api/generated';
import { FilterToolbar } from '@/components/shared/filter-toolbar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { TargetOrganizationSelector } from '@/features/organizations/components/target-organization-selector';
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import { formatRoleLabel } from '@/lib/role-labels';
import type { MembershipStatusFilter } from '../api/users-api';

const SEARCH_DEBOUNCE_MS = 300;

export interface UsersToolbarProps {
  organization: TargetOrganizationContext | null;
  canSelectOrganization: boolean;
  isResolvingOrganization: boolean;
  onOrganizationSelect: (organization: TargetOrganizationContext) => void;
  search: string;
  onSearchChange: (value: string) => void;
  role: MembershipRole | 'ALL';
  roleOptions: readonly MembershipRole[];
  showRoleFilter: boolean;
  onRoleChange: (value: MembershipRole | 'ALL') => void;
  membershipStatus: MembershipStatusFilter;
  onMembershipStatusChange: (value: MembershipStatusFilter) => void;
  canCreateInvitation: boolean;
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
}

export function UsersToolbar({
  organization,
  canSelectOrganization,
  isResolvingOrganization,
  onOrganizationSelect,
  search,
  onSearchChange,
  role,
  roleOptions,
  showRoleFilter,
  onRoleChange,
  membershipStatus,
  onMembershipStatusChange,
  canCreateInvitation,
  hasActiveFilters = false,
  onResetFilters,
}: UsersToolbarProps) {
  const [searchInput, setSearchInput] = useState(search);
  const [prevSearch, setPrevSearch] = useState(search);

  if (prevSearch !== search) {
    setPrevSearch(search);
    setSearchInput(search);
  }

  useEffect(() => {
    const trimmedInput = searchInput.trim();
    const trimmedProp = search.trim();

    if (trimmedInput === trimmedProp) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      onSearchChange(trimmedInput);
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [searchInput, search, onSearchChange]);

  return (
    <FilterToolbar
      hasActiveFilters={hasActiveFilters}
      onResetFilters={onResetFilters}
      footer={
        canCreateInvitation ? (
          <p className="text-text-secondary text-sm">
            Para incorporar usuarios,{' '}
            <Link
              to={ROUTE_PATHS.INVITATIONS}
              className="text-primary font-medium underline-offset-4 hover:underline"
            >
              creá una invitación
            </Link>
            .
          </p>
        ) : undefined
      }
    >
      <div className="w-full sm:w-64">
        <TargetOrganizationSelector
          organization={organization}
          canSelect={canSelectOrganization}
          isResolving={isResolvingOrganization}
          onSelect={onOrganizationSelect}
        />
      </div>

      <div className="w-full sm:max-w-xs">
        <Label htmlFor="users-search" className="mb-1.5 block">
          Buscar
        </Label>
        <div className="relative">
          <SearchIcon
            aria-hidden="true"
            className="text-text-secondary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          />
          <Input
            id="users-search"
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Buscar por nombre o email..."
            className="pl-9"
          />
        </div>
      </div>

      {showRoleFilter && (
        <div className="w-full sm:w-52">
          <Label htmlFor="users-role-filter" className="mb-1.5 block">
            Rol
          </Label>
          <Select
            id="users-role-filter"
            value={role}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'ALL') {
                onRoleChange('ALL');
                return;
              }
              const matchedRole = roleOptions.find(
                (option) => option === value,
              );
              onRoleChange(matchedRole ?? 'ALL');
            }}
          >
            <option value="ALL">Todos</option>
            {roleOptions.map((option) => (
              <option key={option} value={option}>
                {formatRoleLabel(option)}
              </option>
            ))}
          </Select>
        </div>
      )}

      <div className="w-full sm:w-44">
        <Label
          htmlFor="users-membership-status-filter"
          className="mb-1.5 block"
        >
          Estado de membresía
        </Label>
        <Select
          id="users-membership-status-filter"
          value={membershipStatus}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'ACTIVE' || value === 'INACTIVE') {
              onMembershipStatusChange(value);
              return;
            }
            onMembershipStatusChange('ALL');
          }}
        >
          <option value="ALL">Todos</option>
          <option value="ACTIVE">Activas</option>
          <option value="INACTIVE">Inactivas</option>
        </Select>
      </div>
    </FilterToolbar>
  );
}
