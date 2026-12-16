import { useEffect, useState } from 'react';
import { PlusIcon, SearchIcon } from 'lucide-react';
import type {
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
  OrganizationOption,
} from '@/api/generated';
import { FilterToolbar } from '@/components/shared/filter-toolbar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { TargetOrganizationSelector } from '@/features/organizations/components/target-organization-selector';
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import type {
  MaintenanceAssignmentFilter,
  MaintenanceOverdueFilter,
} from '../api/maintenance-api';
import type { MaintenanceTargetOrganization } from '../hooks/use-maintenance-client-filter';
import {
  formatMaintenanceFrequency,
  formatMaintenancePriority,
  formatMaintenanceStatus,
} from '../lib/maintenance-formatters';
import {
  MAINTENANCE_FREQUENCIES,
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_STATUSES,
} from '../schemas/maintenance-schema';

const SEARCH_DEBOUNCE_MS = 300;

export interface MaintenanceToolbarProps {
  isMspSession: boolean;
  isMspAdmin: boolean;
  isMspTechnician: boolean;
  selectedOrganization: MaintenanceTargetOrganization | null;
  selectedOrganizationId: string | null;
  isResolvingOrganization: boolean;
  technicianClientOptions: OrganizationOption[];
  onOrganizationSelect: (organization: TargetOrganizationContext) => void;
  onTechnicianOrganizationChange: (organizationId: string | null) => void;
  onClearOrganization: () => void;
  search: string;
  onSearchChange: (value: string) => void;
  status: MaintenanceStatus | 'ALL';
  onStatusChange: (value: MaintenanceStatus | 'ALL') => void;
  priority: MaintenancePriority | 'ALL';
  onPriorityChange: (value: MaintenancePriority | 'ALL') => void;
  frequency: MaintenanceFrequency | 'ALL';
  onFrequencyChange: (value: MaintenanceFrequency | 'ALL') => void;
  overdue: MaintenanceOverdueFilter;
  onOverdueChange: (value: MaintenanceOverdueFilter) => void;
  assignment: MaintenanceAssignmentFilter;
  onAssignmentChange: (value: MaintenanceAssignmentFilter) => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  canCreate: boolean;
  onCreateClick: () => void;
}

export function MaintenanceToolbar({
  isMspSession,
  isMspAdmin,
  isMspTechnician,
  selectedOrganization,
  selectedOrganizationId,
  isResolvingOrganization,
  technicianClientOptions,
  onOrganizationSelect,
  onTechnicianOrganizationChange,
  onClearOrganization,
  search,
  onSearchChange,
  status,
  onStatusChange,
  priority,
  onPriorityChange,
  frequency,
  onFrequencyChange,
  overdue,
  onOverdueChange,
  assignment,
  onAssignmentChange,
  hasActiveFilters,
  onResetFilters,
  canCreate,
  onCreateClick,
}: MaintenanceToolbarProps) {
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
      actions={
        canCreate ? (
          <Button
            type="button"
            onClick={onCreateClick}
            className="shrink-0"
          >
            <PlusIcon className="size-4" aria-hidden="true" />
            Nueva tarea
          </Button>
        ) : undefined
      }
    >
      {isMspAdmin && (
        <div className="w-full sm:w-72">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-text-primary text-xs font-medium">
              Empresa cliente
            </span>
            {selectedOrganizationId && (
              <button
                type="button"
                onClick={onClearOrganization}
                className="text-primary hover:underline text-xs font-medium"
              >
                Ver todas
              </button>
            )}
          </div>
          <TargetOrganizationSelector
            organization={selectedOrganization}
            canSelect={true}
            isResolving={isResolvingOrganization}
            onSelect={onOrganizationSelect}
            typeFilter="CLIENT"
            emptyLabel="Todas las empresas cliente"
            autoSelectSingle={false}
            label={null}
          />
        </div>
      )}

      {isMspTechnician && (
        <div className="w-full sm:w-64">
          <Label
            htmlFor="maintenance-client-filter"
            className="text-text-primary mb-1.5 block text-xs font-medium"
          >
            Empresa cliente
          </Label>
          <Select
            id="maintenance-client-filter"
            aria-label="Filtrar por empresa cliente"
            value={selectedOrganizationId ?? ''}
            onChange={(event) => {
              const value = event.target.value;
              onTechnicianOrganizationChange(value || null);
            }}
          >
            <option value="">Todas las empresas cliente</option>
            {technicianClientOptions.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </Select>
        </div>
      )}

      <div className="w-full sm:w-64">
        <Label
          htmlFor="maintenance-search"
          className="text-text-primary mb-1.5 block text-xs font-medium"
        >
          Buscar
        </Label>
        <div className="relative">
          <SearchIcon
            className="text-text-secondary pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            id="maintenance-search"
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Código (MNT-...) o título"
            className="pl-8"
          />
        </div>
      </div>

      <div className="w-full sm:w-40">
        <Label
          htmlFor="maintenance-status-filter"
          className="text-text-primary mb-1.5 block text-xs font-medium"
        >
          Estado
        </Label>
        <Select
          id="maintenance-status-filter"
          aria-label="Filtrar por estado"
          value={status}
          onChange={(event) =>
            onStatusChange(
              event.target.value as MaintenanceStatus | 'ALL',
            )
          }
        >
          <option value="ALL">Todos</option>
          {MAINTENANCE_STATUSES.map((item) => (
            <option key={item} value={item}>
              {formatMaintenanceStatus(item)}
            </option>
          ))}
        </Select>
      </div>

      <div className="w-full sm:w-36">
        <Label
          htmlFor="maintenance-priority-filter"
          className="text-text-primary mb-1.5 block text-xs font-medium"
        >
          Prioridad
        </Label>
        <Select
          id="maintenance-priority-filter"
          aria-label="Filtrar por prioridad"
          value={priority}
          onChange={(event) =>
            onPriorityChange(
              event.target.value as MaintenancePriority | 'ALL',
            )
          }
        >
          <option value="ALL">Todas</option>
          {MAINTENANCE_PRIORITIES.map((item) => (
            <option key={item} value={item}>
              {formatMaintenancePriority(item)}
            </option>
          ))}
        </Select>
      </div>

      <div className="w-full sm:w-40">
        <Label
          htmlFor="maintenance-frequency-filter"
          className="text-text-primary mb-1.5 block text-xs font-medium"
        >
          Frecuencia
        </Label>
        <Select
          id="maintenance-frequency-filter"
          aria-label="Filtrar por frecuencia"
          value={frequency}
          onChange={(event) =>
            onFrequencyChange(
              event.target.value as MaintenanceFrequency | 'ALL',
            )
          }
        >
          <option value="ALL">Todas</option>
          {MAINTENANCE_FREQUENCIES.map((item) => (
            <option key={item} value={item}>
              {formatMaintenanceFrequency(item)}
            </option>
          ))}
        </Select>
      </div>

      <div className="w-full sm:w-36">
        <Label
          htmlFor="maintenance-overdue-filter"
          className="text-text-primary mb-1.5 block text-xs font-medium"
        >
          Vencimiento
        </Label>
        <Select
          id="maintenance-overdue-filter"
          aria-label="Filtrar por vencimiento"
          value={overdue}
          onChange={(event) =>
            onOverdueChange(
              event.target.value as MaintenanceOverdueFilter,
            )
          }
        >
          <option value="ALL">Todas</option>
          <option value="OVERDUE">Vencidas</option>
          <option value="ON_TIME">Al día</option>
        </Select>
      </div>

      {isMspSession && (
        <div className="w-full sm:w-40">
          <Label
            htmlFor="maintenance-assignment-filter"
            className="text-text-primary mb-1.5 block text-xs font-medium"
          >
            Asignación
          </Label>
          <Select
            id="maintenance-assignment-filter"
            aria-label="Filtrar por asignación"
            value={assignment}
            onChange={(event) =>
              onAssignmentChange(
                event.target.value as MaintenanceAssignmentFilter,
              )
            }
          >
            <option value="ALL">Todas</option>
            <option value="UNASSIGNED">Sin asignar</option>
            <option value="MINE">Mis tareas</option>
          </Select>
        </div>
      )}
    </FilterToolbar>
  );
}
