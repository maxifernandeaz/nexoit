import { useEffect, useState } from 'react';
import {
  AlertCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  SearchIcon,
  UserRoundIcon,
} from 'lucide-react';
import type { AssetAssignedUserSummary } from '@/api/generated';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import {
  ASSIGNEE_OPTIONS_PAGE_SIZE,
  toAssigneeSummary,
  useAssigneeOptions,
} from '../hooks/use-assignee-options';

const SEARCH_DEBOUNCE_MS = 300;

export interface AssetAssigneePickerProps {
  organizationId: string | null;
  value: string | null;
  assignee: AssetAssignedUserSummary | null;
  canAssign: boolean;
  disabled?: boolean;
  onChange: (assignee: AssetAssignedUserSummary | null) => void;
  error?: string;
}

function AssigneeSummary({ assignee }: { assignee: AssetAssignedUserSummary }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="text-text-primary truncate text-sm font-medium">
        {assignee.fullName}
      </span>
      <span className="text-text-secondary truncate text-xs">
        {assignee.email}
      </span>
    </span>
  );
}

export function AssetAssigneePicker({
  organizationId,
  value,
  assignee,
  canAssign,
  disabled = false,
  onChange,
  error,
}: AssetAssigneePickerProps) {
  const [expanded, setExpanded] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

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

  const isInteractive = canAssign && !disabled;
  const listQuery = useAssigneeOptions(
    {
      organizationId,
      page,
      ...(search ? { search } : {}),
    },
    isInteractive && expanded,
  );

  const currentAssignee = value ? assignee : null;
  const meta = listQuery.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = meta?.totalPages ?? 0;
  const start =
    total === 0
      ? 0
      : Math.min((page - 1) * ASSIGNEE_OPTIONS_PAGE_SIZE + 1, total);
  const end =
    total === 0 ? 0 : Math.min(page * ASSIGNEE_OPTIONS_PAGE_SIZE, total);
  const items = listQuery.data?.items ?? [];
  const isBusy = listQuery.isLoading || listQuery.isFetching;

  const collapse = () => {
    setExpanded(false);
    setSearchInput('');
    setSearch('');
    setPage(1);
  };

  const handleSelect = (member: {
    id: string;
    email: string;
    fullName: string;
  }) => {
    onChange(toAssigneeSummary(member));
    collapse();
  };

  const handleClear = () => {
    onChange(null);
  };

  return (
    <div className="space-y-1.5">
      <Label>Responsable</Label>

      {!canAssign ? (
        <div className="border-border bg-bg-subtle flex min-h-9 items-center rounded-md border px-3 py-1.5">
          {currentAssignee ? (
            <AssigneeSummary assignee={currentAssignee} />
          ) : (
            <span className="text-text-secondary text-sm">
              Sin responsable asignado
            </span>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="border-border bg-bg-surface flex min-h-9 items-center justify-between gap-3 rounded-md border px-3 py-1.5">
            <span className="flex min-w-0 items-center gap-2">
              <UserRoundIcon
                aria-hidden="true"
                className="text-text-secondary size-4 shrink-0"
              />
              {currentAssignee ? (
                <AssigneeSummary assignee={currentAssignee} />
              ) : (
                <span className="text-text-secondary text-sm">
                  Sin responsable asignado
                </span>
              )}
            </span>
            <span className="flex shrink-0 items-center gap-2">
              {currentAssignee && !disabled && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClear}
                >
                  Quitar asignación
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-expanded={expanded}
                aria-controls="asset-assignee-options"
                onClick={() => (expanded ? collapse() : setExpanded(true))}
                disabled={disabled}
              >
                {expanded
                  ? 'Cerrar'
                  : currentAssignee
                    ? 'Cambiar'
                    : 'Seleccionar'}
              </Button>
            </span>
          </div>

          {disabled && (
            <p className="text-text-secondary text-xs">
              No se puede asignar un responsable en el estado actual.
            </p>
          )}

          {error && (
            <p role="alert" className="text-destructive text-xs font-medium">
              {error}
            </p>
          )}

          {expanded && !disabled && (
            <div
              id="asset-assignee-options"
              className="border-border space-y-3 rounded-md border p-3"
            >
              <div>
                <label
                  htmlFor="asset-assignee-search"
                  className="text-text-secondary mb-1.5 block text-xs font-medium"
                >
                  Buscar responsable
                </label>
                <div className="relative">
                  <SearchIcon
                    aria-hidden="true"
                    className="text-text-secondary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
                  />
                  <Input
                    id="asset-assignee-search"
                    type="search"
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Buscar por nombre o email..."
                    className="pl-9"
                  />
                </div>
              </div>

              {listQuery.isLoading && (
                <div className="space-y-2" aria-label="Cargando responsables">
                  <Skeleton className="h-11 w-full" />
                  <Skeleton className="h-11 w-full" />
                </div>
              )}

              {listQuery.isError && (
                <Alert variant="destructive">
                  <AlertCircleIcon className="size-4" />
                  <AlertTitle>
                    No se pudieron cargar los responsables
                  </AlertTitle>
                  <AlertDescription className="mt-2 space-y-2">
                    <p>{formatApiErrorMessage(listQuery.error)}</p>
                    <Button
                      type="button"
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
                items.length === 0 && (
                  <p className="text-text-secondary py-4 text-center text-sm">
                    {search
                      ? 'No se encontraron usuarios para la búsqueda.'
                      : 'No hay usuarios activos disponibles.'}
                  </p>
                )}

              {!listQuery.isError && items.length > 0 && (
                <ul className="max-h-64 space-y-2 overflow-y-auto">
                  {items.map((member) => {
                    const isSelected = member.id === value;
                    const isMemberActive = member.userIsActive;
                    return (
                      <li key={member.id}>
                        <button
                          type="button"
                          onClick={() => handleSelect(member)}
                          aria-pressed={isSelected}
                          disabled={!isMemberActive}
                          className={`border-border bg-bg-surface hover:bg-accent focus-visible:outline-ring flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${
                            isSelected ? 'ring-ring ring-2' : ''
                          }`}
                        >
                          <span className="flex min-w-0 flex-col">
                            <span className="text-text-primary truncate text-sm font-medium">
                              {member.fullName}
                            </span>
                            <span className="text-text-secondary truncate text-xs">
                              {member.email}
                            </span>
                          </span>
                          {!isMemberActive && (
                            <span className="text-text-secondary shrink-0 text-xs">
                              Inactivo
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {!listQuery.isError && total > 0 && (
                <div className="flex items-center justify-between gap-3">
                  <Button
                    type="button"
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
                    type="button"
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
          )}
        </div>
      )}
    </div>
  );
}
