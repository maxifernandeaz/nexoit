import { useEffect, useState } from 'react';
import {
  AlertCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  SearchIcon,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScopeBadge } from '@/components/layout/scope-badge';
import { Skeleton } from '@/components/ui/skeleton';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import {
  TARGET_ORGANIZATIONS_PAGE_SIZE,
  toTargetOrganizationContext,
  useTargetOrganizationsList,
  type TargetOrganizationContext,
} from '../hooks/use-target-organizations';
import type { OrganizationType } from '@/api/generated';

const SEARCH_DEBOUNCE_MS = 300;

export interface TargetOrganizationPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedOrganizationId: string | null;
  onSelect: (organization: TargetOrganizationContext) => void;
  typeFilter?: OrganizationType;
  emptyLabel?: string;
}

export function TargetOrganizationPickerDialog({
  open,
  onOpenChange,
  selectedOrganizationId,
  onSelect,
  typeFilter,
  emptyLabel,
}: TargetOrganizationPickerDialogProps) {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setSearchInput('');
      setSearch('');
      setPage(1);
    }
    onOpenChange(nextOpen);
  };

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === search) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setSearch(trimmed);
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [searchInput, search]);

  const listQuery = useTargetOrganizationsList(
    {
      page,
      limit: TARGET_ORGANIZATIONS_PAGE_SIZE,
      ...(search ? { search } : {}),
    },
    open,
  );

  const meta = listQuery.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = meta?.totalPages ?? 0;
  const start =
    total === 0
      ? 0
      : Math.min((page - 1) * TARGET_ORGANIZATIONS_PAGE_SIZE + 1, total);
  const end =
    total === 0 ? 0 : Math.min(page * TARGET_ORGANIZATIONS_PAGE_SIZE, total);
  const items = listQuery.data?.items ?? [];
  const filteredItems = typeFilter
    ? items.filter((item) => item.type === typeFilter)
    : items;

  const isBusy = listQuery.isLoading || listQuery.isFetching;

  const handleSelect = (organization: TargetOrganizationContext) => {
    onSelect(organization);
    handleOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Seleccionar organización</DialogTitle>
          <DialogDescription>
            Buscá y elegí la organización sobre la que querés operar.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div>
            <Label
              htmlFor="target-organization-search"
              className="mb-1.5 block"
            >
              Buscar organización
            </Label>
            <div className="relative">
              <SearchIcon
                aria-hidden="true"
                className="text-text-secondary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              />
              <Input
                id="target-organization-search"
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Buscar por nombre o slug..."
                className="pl-9"
              />
            </div>
          </div>

          {listQuery.isLoading && (
            <div className="space-y-2" aria-label="Cargando organizaciones">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          )}

          {listQuery.isError && (
            <Alert variant="destructive">
              <AlertCircleIcon className="size-4" />
              <AlertTitle>No se pudieron cargar las organizaciones</AlertTitle>
              <AlertDescription className="mt-2 space-y-2">
                <p>{formatApiErrorMessage(listQuery.error)}</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void listQuery.refetch()}
                >
                  Reintentar
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {!listQuery.isLoading &&
            !listQuery.isError &&
            filteredItems.length === 0 && (
              <p className="text-text-secondary py-6 text-center text-sm">
                {typeFilter === 'CLIENT'
                  ? 'No hay empresas cliente disponibles.'
                  : search
                    ? 'No se encontraron organizaciones para la búsqueda.'
                    : (emptyLabel ?? 'No hay organizaciones disponibles.')}
              </p>
            )}

          {!listQuery.isError && filteredItems.length > 0 && (
            <ul className="space-y-2">
              {filteredItems.map((organization) => {
                const isSelected = organization.id === selectedOrganizationId;
                return (
                  <li key={organization.id}>
                    <button
                      type="button"
                      onClick={() =>
                        handleSelect(toTargetOrganizationContext(organization))
                      }
                      aria-pressed={isSelected}
                      className={`border-border bg-bg-surface hover:bg-accent focus-visible:outline-ring flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${
                        isSelected ? 'ring-ring ring-2' : ''
                      }`}
                    >
                      <span className="flex min-w-0 flex-col">
                        <span className="text-text-primary truncate text-sm font-medium">
                          {organization.name}
                        </span>
                        <span className="text-text-secondary truncate font-mono text-xs">
                          {organization.slug}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <ScopeBadge scope={organization.type} />
                        <Badge
                          variant={
                            organization.status === 'ACTIVE'
                              ? 'active'
                              : 'warning'
                          }
                        >
                          {organization.status === 'ACTIVE'
                            ? 'Activa'
                            : 'Suspendida'}
                        </Badge>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {!listQuery.isError && total > 0 && (
            <div className="flex items-center justify-between gap-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((prev) => Math.max(prev - 1, 1))}
                disabled={page <= 1 || isBusy}
              >
                <ChevronLeftIcon aria-hidden="true" className="size-4" />
                Anterior
              </Button>
              <span className="text-text-secondary text-xs">
                {start}-{end} de {total}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setPage((prev) => Math.min(prev + 1, totalPages))
                }
                disabled={page >= totalPages || isBusy}
              >
                Siguiente
                <ChevronRightIcon aria-hidden="true" className="size-4" />
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
