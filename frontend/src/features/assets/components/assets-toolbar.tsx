import { useEffect, useState } from 'react';
import { PlusIcon, SearchIcon } from 'lucide-react';
import type { AssetCategory, AssetStatus } from '@/api/generated';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TargetOrganizationSelector } from '@/features/organizations/components/target-organization-selector';
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import type { AssignmentFilter } from '../api/assets-api';
import type { AssetsTargetOrganization } from '../hooks/use-assets-target-organization';
import { formatAssetCategory, formatAssetStatus } from '../lib/asset-formatters';
import { ASSET_CATEGORIES, ASSET_STATUSES } from '../schemas/asset-schema';

const SEARCH_DEBOUNCE_MS = 300;

export interface AssetsToolbarProps {
  organization: AssetsTargetOrganization | null;
  canSelectOrganization: boolean;
  isResolvingOrganization: boolean;
  onOrganizationSelect: (organization: TargetOrganizationContext) => void;
  search: string;
  onSearchChange: (value: string) => void;
  category: AssetCategory | 'ALL';
  onCategoryChange: (value: AssetCategory | 'ALL') => void;
  status: AssetStatus | 'ALL';
  onStatusChange: (value: AssetStatus | 'ALL') => void;
  assignment: AssignmentFilter;
  onAssignmentChange: (value: AssignmentFilter) => void;
  showCreateButton: boolean;
  canCreate: boolean;
  onCreateClick: () => void;
}

export function AssetsToolbar({
  organization,
  canSelectOrganization,
  isResolvingOrganization,
  onOrganizationSelect,
  search,
  onSearchChange,
  category,
  onCategoryChange,
  status,
  onStatusChange,
  assignment,
  onAssignmentChange,
  showCreateButton,
  canCreate,
  onCreateClick,
}: AssetsToolbarProps) {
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
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-64">
          <TargetOrganizationSelector
            organization={organization}
            canSelect={canSelectOrganization}
            isResolving={isResolvingOrganization}
            onSelect={onOrganizationSelect}
            typeFilter="CLIENT"
            emptyLabel="Seleccioná una empresa cliente"
            autoSelectSingle={false}
          />
        </div>

        <div className="w-full sm:max-w-xs">
          <Label htmlFor="assets-search" className="mb-1.5 block">
            Buscar
          </Label>
          <div className="relative">
            <SearchIcon
              aria-hidden="true"
              className="text-text-secondary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            />
            <Input
              id="assets-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Buscar por nombre, etiqueta o serie..."
              className="pl-9"
            />
          </div>
        </div>

        <div className="w-full sm:w-44">
          <Label htmlFor="assets-category-filter" className="mb-1.5 block">
            Categoría
          </Label>
          <select
            id="assets-category-filter"
            value={category}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'ALL') {
                onCategoryChange('ALL');
                return;
              }
              const matched = ASSET_CATEGORIES.find(
                (option) => option === value,
              );
              onCategoryChange(matched ?? 'ALL');
            }}
            className="border-input bg-bg-surface text-text-primary focus-visible:outline-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <option value="ALL">Todas</option>
            {ASSET_CATEGORIES.map((option) => (
              <option key={option} value={option}>
                {formatAssetCategory(option)}
              </option>
            ))}
          </select>
        </div>

        <div className="w-full sm:w-44">
          <Label htmlFor="assets-status-filter" className="mb-1.5 block">
            Estado
          </Label>
          <select
            id="assets-status-filter"
            value={status}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'ALL') {
                onStatusChange('ALL');
                return;
              }
              const matched = ASSET_STATUSES.find((option) => option === value);
              onStatusChange(matched ?? 'ALL');
            }}
            className="border-input bg-bg-surface text-text-primary focus-visible:outline-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <option value="ALL">Todos</option>
            {ASSET_STATUSES.map((option) => (
              <option key={option} value={option}>
                {formatAssetStatus(option)}
              </option>
            ))}
          </select>
        </div>

        <div className="w-full sm:w-40">
          <Label htmlFor="assets-assignment-filter" className="mb-1.5 block">
            Asignación
          </Label>
          <select
            id="assets-assignment-filter"
            value={assignment}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'ASSIGNED' || value === 'UNASSIGNED') {
                onAssignmentChange(value);
                return;
              }
              onAssignmentChange('ALL');
            }}
            className="border-input bg-bg-surface text-text-primary focus-visible:outline-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <option value="ALL">Todos</option>
            <option value="ASSIGNED">Asignados</option>
            <option value="UNASSIGNED">Sin asignar</option>
          </select>
        </div>
      </div>

      {showCreateButton && (
        <Button
          type="button"
          onClick={onCreateClick}
          disabled={!canCreate}
          className="shrink-0"
        >
          <PlusIcon aria-hidden="true" className="size-4" />
          Nuevo activo
        </Button>
      )}
    </div>
  );
}
