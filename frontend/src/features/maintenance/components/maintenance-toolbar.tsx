import { useEffect, useState } from 'react';
import { PlusIcon, SearchIcon, XIcon } from 'lucide-react';
import type {
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
  OrganizationOption,
} from '@/api/generated';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
    <div className="border-border bg-bg-surface rounded-lg border p-4 shadow-xs">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-wrap items-end gap-3">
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
                    className="text-text-muted hover:text-text-primary text-xs underline"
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
              <select
                id="maintenance-client-filter"
                aria-label="Filtrar por empresa cliente"
                value={selectedOrganizationId ?? ''}
                onChange={(event) => {
                  const value = event.target.value;
                  onTechnicianOrganizationChange(value || null);
                }}
                className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
              >
                <option value="">Todas las empresas cliente</option>
                {technicianClientOptions.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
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
                className="text-text-muted pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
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
            <select
              id="maintenance-status-filter"
              aria-label="Filtrar por estado"
              value={status}
              onChange={(event) =>
                onStatusChange(
                  event.target.value as MaintenanceStatus | 'ALL',
                )
              }
              className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
            >
              <option value="ALL">Todos</option>
              {MAINTENANCE_STATUSES.map((item) => (
                <option key={item} value={item}>
                  {formatMaintenanceStatus(item)}
                </option>
              ))}
            </select>
          </div>

          <div className="w-full sm:w-36">
            <Label
              htmlFor="maintenance-priority-filter"
              className="text-text-primary mb-1.5 block text-xs font-medium"
            >
              Prioridad
            </Label>
            <select
              id="maintenance-priority-filter"
              aria-label="Filtrar por prioridad"
              value={priority}
              onChange={(event) =>
                onPriorityChange(
                  event.target.value as MaintenancePriority | 'ALL',
                )
              }
              className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
            >
              <option value="ALL">Todas</option>
              {MAINTENANCE_PRIORITIES.map((item) => (
                <option key={item} value={item}>
                  {formatMaintenancePriority(item)}
                </option>
              ))}
            </select>
          </div>

          <div className="w-full sm:w-40">
            <Label
              htmlFor="maintenance-frequency-filter"
              className="text-text-primary mb-1.5 block text-xs font-medium"
            >
              Frecuencia
            </Label>
            <select
              id="maintenance-frequency-filter"
              aria-label="Filtrar por frecuencia"
              value={frequency}
              onChange={(event) =>
                onFrequencyChange(
                  event.target.value as MaintenanceFrequency | 'ALL',
                )
              }
              className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
            >
              <option value="ALL">Todas</option>
              {MAINTENANCE_FREQUENCIES.map((item) => (
                <option key={item} value={item}>
                  {formatMaintenanceFrequency(item)}
                </option>
              ))}
            </select>
          </div>

          <div className="w-full sm:w-36">
            <Label
              htmlFor="maintenance-overdue-filter"
              className="text-text-primary mb-1.5 block text-xs font-medium"
            >
              Vencimiento
            </Label>
            <select
              id="maintenance-overdue-filter"
              aria-label="Filtrar por vencimiento"
              value={overdue}
              onChange={(event) =>
                onOverdueChange(
                  event.target.value as MaintenanceOverdueFilter,
                )
              }
              className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
            >
              <option value="ALL">Todas</option>
              <option value="OVERDUE">Vencidas</option>
              <option value="ON_TIME">Al día</option>
            </select>
          </div>

          {isMspSession && (
            <div className="w-full sm:w-40">
              <Label
                htmlFor="maintenance-assignment-filter"
                className="text-text-primary mb-1.5 block text-xs font-medium"
              >
                Asignación
              </Label>
              <select
                id="maintenance-assignment-filter"
                aria-label="Filtrar por asignación"
                value={assignment}
                onChange={(event) =>
                  onAssignmentChange(
                    event.target.value as MaintenanceAssignmentFilter,
                  )
                }
                className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
              >
                <option value="ALL">Todas</option>
                <option value="UNASSIGNED">Sin asignar</option>
                <option value="MINE">Mis tareas</option>
              </select>
            </div>
          )}

          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onResetFilters}
              className="text-text-secondary"
            >
              <XIcon className="mr-1 size-4" aria-hidden="true" />
              Limpiar filtros
            </Button>
          )}
        </div>

        {canCreate && (
          <Button
            type="button"
            onClick={onCreateClick}
            className="shrink-0"
          >
            <PlusIcon className="mr-1.5 size-4" aria-hidden="true" />
            Nueva tarea
          </Button>
        )}
      </div>
    </div>
  );
}
