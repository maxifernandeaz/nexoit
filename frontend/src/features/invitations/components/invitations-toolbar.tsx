import { Link } from 'react-router';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import { Label } from '@/components/ui/label';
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
}: InvitationsToolbarProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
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
          <select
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
            className="border-input bg-bg-surface text-text-primary focus-visible:outline-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <option value="ALL">Todos</option>
            <option value="PENDING">Pendientes</option>
            <option value="ACCEPTED">Aceptadas</option>
            <option value="REVOKED">Revocadas</option>
            <option value="EXPIRED">Expiradas</option>
          </select>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={onCreateClick}
            className="border-input bg-bg-surface text-text-primary hover:bg-accent focus-visible:outline-ring ml-auto inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            Nueva invitación
          </button>
        )}
      </div>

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
    </div>
  );
}
