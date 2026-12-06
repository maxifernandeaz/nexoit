import { useEffect, useState } from 'react';
import { PlusIcon, SearchIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { OrganizationStatusFilter } from '../api/organizations-api';

export interface OrganizationsToolbarProps {
  search: string;
  status: OrganizationStatusFilter;
  canCreate: boolean;
  onSearchChange: (value: string) => void;
  onStatusChange: (value: OrganizationStatusFilter) => void;
  onCreateClick: () => void;
}

const SEARCH_DEBOUNCE_MS = 300;

export function OrganizationsToolbar({
  search,
  status,
  canCreate,
  onSearchChange,
  onStatusChange,
  onCreateClick,
}: OrganizationsToolbarProps) {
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
      <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-end">
        <div className="w-full sm:max-w-xs">
          <Label htmlFor="organizations-search" className="mb-1.5 block">
            Buscar
          </Label>
          <div className="relative">
            <SearchIcon
              aria-hidden="true"
              className="text-text-secondary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            />
            <Input
              id="organizations-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Buscar por nombre o slug..."
              className="pl-9"
            />
          </div>
        </div>

        <div className="w-full sm:w-48">
          <Label htmlFor="organizations-status-filter" className="mb-1.5 block">
            Estado
          </Label>
          <select
            id="organizations-status-filter"
            value={status}
            onChange={(event) =>
              onStatusChange(event.target.value as OrganizationStatusFilter)
            }
            className="border-input bg-bg-surface text-text-primary focus-visible:outline-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <option value="ALL">Todos</option>
            <option value="ACTIVE">Activas</option>
            <option value="SUSPENDED">Suspendidas</option>
          </select>
        </div>
      </div>

      {canCreate && (
        <Button onClick={onCreateClick} className="shrink-0">
          <PlusIcon aria-hidden="true" className="size-4" />
          Nueva organización
        </Button>
      )}
    </div>
  );
}
