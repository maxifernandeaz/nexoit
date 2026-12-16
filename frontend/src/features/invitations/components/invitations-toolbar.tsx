import { PlusIcon } from 'lucide-react';
import { Link } from 'react-router';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import { FilterToolbar } from '@/components/shared/filter-toolbar';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { TargetOrganizationSelector } from '@/features/organizations/components/target-organization-selector';
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import type { InvitationStatusFilter } from '../api/invitations-api';

export interface InvitationsToolbarProps {
  organization: TargetOrganizationContext | null;
  canSelectOrganization: boolean;
  isResolvingOrganization: boolean;
  onOrganizationSelect: (organization: TargetOrganizationContext) => void;
  statusFilter: InvitationStatusFilter;
  onStatusChange: (value: InvitationStatusFilter) => void;
  canCreate: boolean;
  onCreateClick: () => void;
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
}

export function InvitationsToolbar({
  organization,
  canSelectOrganization,
  isResolvingOrganization,
  onOrganizationSelect,
  statusFilter,
  onStatusChange,
  canCreate,
  onCreateClick,
  hasActiveFilters = false,
  onResetFilters,
}: InvitationsToolbarProps) {
  return (
    <FilterToolbar
      hasActiveFilters={hasActiveFilters}
      onResetFilters={onResetFilters}
      actions={
        canCreate ? (
          <Button type="button" onClick={onCreateClick} className="shrink-0">
            <PlusIcon aria-hidden="true" className="size-4" />
            Nueva invitación
          </Button>
        ) : undefined
      }
      footer={
        <p className="text-text-secondary text-sm">
          Para gestionar usuarios, revisá{' '}
          <Link
            to={ROUTE_PATHS.USERS}
            className="text-primary font-medium underline-offset-4 hover:underline"
          >
            Usuarios
          </Link>
          .
        </p>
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

      <div className="w-full sm:w-52">
        <Label htmlFor="invitations-status-filter" className="mb-1.5 block">
          Estado
        </Label>
        <Select
          id="invitations-status-filter"
          value={statusFilter}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'ALL') {
              onStatusChange('ALL');
              return;
            }
            if (
              value === 'PENDING' ||
              value === 'ACCEPTED' ||
              value === 'REVOKED' ||
              value === 'EXPIRED'
            ) {
              onStatusChange(value);
              return;
            }
            onStatusChange('ALL');
          }}
        >
          <option value="ALL">Todos</option>
          <option value="PENDING">Pendientes</option>
          <option value="ACCEPTED">Aceptadas</option>
          <option value="REVOKED">Revocadas</option>
          <option value="EXPIRED">Expiradas</option>
        </Select>
      </div>
    </FilterToolbar>
  );
}
