import { useEffect, useState } from 'react';
import { PlusIcon, SearchIcon } from 'lucide-react';
import type {
  OrganizationOption,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '@/api/generated';
import { FilterToolbar } from '@/components/shared/filter-toolbar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { TargetOrganizationSelector } from '@/features/organizations/components/target-organization-selector';
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import type { AssignmentFilter } from '../api/tickets-api';
import type { TicketsTargetOrganization } from '../hooks/use-tickets-client-filter';
import {
  formatTicketCategory,
  formatTicketPriority,
  formatTicketStatus,
} from '../lib/ticket-formatters';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
} from '../schemas/ticket-schema';

const SEARCH_DEBOUNCE_MS = 300;

export interface TicketsToolbarProps {
  isMspSession: boolean;
  isMspAdmin: boolean;
  isMspTechnician: boolean;
  selectedOrganization: TicketsTargetOrganization | null;
  selectedOrganizationId: string | null;
  isResolvingOrganization: boolean;
  technicianClientOptions: OrganizationOption[];
  onOrganizationSelect: (organization: TargetOrganizationContext) => void;
  onTechnicianOrganizationChange: (organizationId: string | null) => void;
  onClearOrganization: () => void;
  search: string;
  onSearchChange: (value: string) => void;
  status: TicketStatus | 'ALL';
  onStatusChange: (value: TicketStatus | 'ALL') => void;
  priority: TicketPriority | 'ALL';
  onPriorityChange: (value: TicketPriority | 'ALL') => void;
  category: TicketCategory | 'ALL';
  onCategoryChange: (value: TicketCategory | 'ALL') => void;
  assignment: AssignmentFilter;
  onAssignmentChange: (value: AssignmentFilter) => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  canCreate: boolean;
  onCreateClick: () => void;
}

export function TicketsToolbar({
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
  category,
  onCategoryChange,
  assignment,
  onAssignmentChange,
  hasActiveFilters,
  onResetFilters,
  canCreate,
  onCreateClick,
}: TicketsToolbarProps) {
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
            <PlusIcon aria-hidden="true" className="size-4" />
            Nuevo ticket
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
                Ver todos
              </button>
            )}
          </div>
          <TargetOrganizationSelector
            organization={selectedOrganization}
            canSelect={true}
            isResolving={isResolvingOrganization}
            onSelect={onOrganizationSelect}
            typeFilter="CLIENT"
            emptyLabel="Todos los clientes"
            autoSelectSingle={false}
            label={null}
          />
        </div>
      )}

      {isMspTechnician && (
        <div className="w-full sm:w-56">
          <Label htmlFor="tickets-client-filter" className="mb-1.5 block">
            Empresa cliente
          </Label>
          <Select
            id="tickets-client-filter"
            value={selectedOrganizationId ?? 'ALL'}
            onChange={(event) => {
              const value = event.target.value;
              onTechnicianOrganizationChange(
                value === 'ALL' ? null : value,
              );
            }}
          >
            <option value="ALL">Todos los clientes</option>
            {technicianClientOptions.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </Select>
        </div>
      )}

      <div className="w-full sm:w-64">
        <Label htmlFor="tickets-search" className="mb-1.5 block">
          Buscar
        </Label>
        <div className="relative">
          <SearchIcon
            aria-hidden="true"
            className="text-text-secondary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          />
          <Input
            id="tickets-search"
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Buscar por código, título o descripción..."
            className="pl-9"
          />
        </div>
      </div>

      <div className="w-full sm:w-44">
        <Label htmlFor="tickets-status-filter" className="mb-1.5 block">
          Estado
        </Label>
        <Select
          id="tickets-status-filter"
          value={status}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'ALL') {
              onStatusChange('ALL');
              return;
            }
            const matched = TICKET_STATUSES.find((item) => item === value);
            if (matched) {
              onStatusChange(matched);
            }
          }}
        >
          <option value="ALL">Todos los estados</option>
          {TICKET_STATUSES.map((item) => (
            <option key={item} value={item}>
              {formatTicketStatus(item)}
            </option>
          ))}
        </Select>
      </div>

      <div className="w-full sm:w-40">
        <Label htmlFor="tickets-priority-filter" className="mb-1.5 block">
          Prioridad
        </Label>
        <Select
          id="tickets-priority-filter"
          value={priority}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'ALL') {
              onPriorityChange('ALL');
              return;
            }
            const matched = TICKET_PRIORITIES.find((item) => item === value);
            if (matched) {
              onPriorityChange(matched);
            }
          }}
        >
          <option value="ALL">Todas</option>
          {TICKET_PRIORITIES.map((item) => (
            <option key={item} value={item}>
              {formatTicketPriority(item)}
            </option>
          ))}
        </Select>
      </div>

      <div className="w-full sm:w-40">
        <Label htmlFor="tickets-category-filter" className="mb-1.5 block">
          Categoría
        </Label>
        <Select
          id="tickets-category-filter"
          value={category}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'ALL') {
              onCategoryChange('ALL');
              return;
            }
            const matched = TICKET_CATEGORIES.find((item) => item === value);
            if (matched) {
              onCategoryChange(matched);
            }
          }}
        >
          <option value="ALL">Todas</option>
          {TICKET_CATEGORIES.map((item) => (
            <option key={item} value={item}>
              {formatTicketCategory(item)}
            </option>
          ))}
        </Select>
      </div>

      {isMspSession && (
        <div className="w-full sm:w-40">
          <Label
            htmlFor="tickets-assignment-filter"
            className="mb-1.5 block"
          >
            Asignación
          </Label>
          <Select
            id="tickets-assignment-filter"
            value={assignment}
            onChange={(event) => {
              const value = event.target.value;
              if (
                value === 'ALL' ||
                value === 'UNASSIGNED' ||
                value === 'MINE'
              ) {
                onAssignmentChange(value);
              }
            }}
          >
            <option value="ALL">Todos</option>
            <option value="UNASSIGNED">Sin asignar</option>
            <option value="MINE">Mis tickets</option>
          </Select>
        </div>
      )}
    </FilterToolbar>
  );
}
