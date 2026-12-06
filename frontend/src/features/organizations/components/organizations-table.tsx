import {
  AlertCircleIcon,
  Building2Icon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  MoreHorizontalIcon,
  PauseCircleIcon,
  PencilIcon,
  PlayCircleIcon,
  Trash2Icon,
} from 'lucide-react';
import type {
  OrganizationListMeta,
  OrganizationResponse,
} from '@/api/generated';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { buildPermissionContext, can } from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import {
  formatOrganizationDate,
  formatOrganizationErrorMessage,
} from '../lib/organization-formatters';

export interface OrganizationsTableProps {
  items: OrganizationResponse[];
  meta: OrganizationListMeta | undefined;
  page: number;
  hasActiveFilters: boolean;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  onPageChange: (nextPage: number) => void;
  onResetToFirstPage: () => void;
  onViewDetail: (organization: OrganizationResponse) => void;
  onEdit: (organization: OrganizationResponse) => void;
  onSuspend: (organization: OrganizationResponse) => void;
  onReactivate: (organization: OrganizationResponse) => void;
  onDelete: (organization: OrganizationResponse) => void;
}

export function OrganizationsTable({
  items,
  meta,
  page,
  hasActiveFilters,
  isLoading,
  isError,
  error,
  onRetry,
  onPageChange,
  onResetToFirstPage,
  onViewDetail,
  onEdit,
  onSuspend,
  onReactivate,
  onDelete,
}: OrganizationsTableProps) {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  if (isLoading) {
    return (
      <div
        aria-label="Cargando organizaciones"
        className="border-border bg-bg-surface space-y-3 rounded-lg border p-4 shadow-xs"
      >
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="flex items-center justify-between gap-4">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-8 w-8" />
          </div>
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <Alert variant="destructive">
        <AlertCircleIcon className="size-4" />
        <AlertTitle>No pudimos cargar las organizaciones</AlertTitle>
        <AlertDescription className="mt-2 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span>{formatOrganizationErrorMessage(error)}</span>
          <Button variant="outline" size="sm" onClick={onRetry}>
            Reintentar
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  if (meta && meta.totalPages > 0 && page > meta.totalPages) {
    return (
      <div className="border-border bg-bg-surface flex flex-col items-center justify-center rounded-lg border px-6 py-12 text-center shadow-xs">
        <Building2Icon
          aria-hidden="true"
          className="text-text-secondary mb-3 size-10 opacity-60"
        />
        <h2 className="text-text-primary text-base font-semibold">
          Página fuera de rango
        </h2>
        <p className="text-text-secondary mt-1 max-w-md text-sm">
          La página {page} supera el total disponible ({meta.totalPages}).
        </p>
        <Button
          variant="outline"
          className="mt-4"
          onClick={onResetToFirstPage}
        >
          Volver a la página 1
        </Button>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="border-border bg-bg-surface flex flex-col items-center justify-center rounded-lg border px-6 py-12 text-center shadow-xs">
        <Building2Icon
          aria-hidden="true"
          className="text-text-secondary mb-3 size-10 opacity-60"
        />
        <h2 className="text-text-primary text-base font-semibold">
          {hasActiveFilters
            ? 'No encontramos organizaciones con esos filtros'
            : 'Todavía no hay organizaciones registradas'}
        </h2>
        <p className="text-text-secondary mt-1 max-w-md text-sm">
          {hasActiveFilters
            ? 'Probá ajustando el texto de búsqueda o el filtro de estado.'
            : 'Cuando se cree una organización aparecerá listada aquí.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="border-border bg-bg-surface overflow-hidden rounded-lg border shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nombre</TableHead>
              <TableHead>Slug</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Creada</TableHead>
              <TableHead className="text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((org) => {
              const targetCtx = buildPermissionContext(
                { status, user, activeOrganization },
                { id: org.id, type: org.type, status: org.status },
              );
              const canRead = can(targetCtx, 'organizations', 'read');
              const canEdit = can(targetCtx, 'organizations', 'edit');
              const canSuspend = can(targetCtx, 'organizations', 'suspend');
              const canReactivate = can(
                targetCtx,
                'organizations',
                'reactivate',
              );
              const canDelete = can(targetCtx, 'organizations', 'delete');
              const isActiveInSession = activeOrganization?.id === org.id;

              return (
                <TableRow key={org.id}>
                  <TableCell className="font-medium">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onViewDetail(org)}
                        className="text-text-primary hover:text-primary focus-visible:outline-ring rounded-xs text-left font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        {org.name}
                      </button>
                      {isActiveInSession && (
                        <Badge variant="outline">Sesión activa</Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <code className="bg-bg-subtle text-text-secondary rounded px-1.5 py-0.5 font-mono text-xs">
                      {org.slug}
                    </code>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={org.type === 'MSP' ? 'secondary' : 'neutral'}
                    >
                      {org.type}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={org.status === 'ACTIVE' ? 'active' : 'warning'}
                    >
                      {org.status === 'ACTIVE' ? 'Activa' : 'Suspendida'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-text-secondary text-sm">
                    {formatOrganizationDate(org.createdAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Acciones para ${org.name}`}
                        >
                          <MoreHorizontalIcon className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {canRead && (
                          <DropdownMenuItem onSelect={() => onViewDetail(org)}>
                            <EyeIcon className="size-4" />
                            Ver detalle
                          </DropdownMenuItem>
                        )}
                        {canEdit && (
                          <DropdownMenuItem onSelect={() => onEdit(org)}>
                            <PencilIcon className="size-4" />
                            Editar
                          </DropdownMenuItem>
                        )}
                        {canSuspend && (
                          <DropdownMenuItem onSelect={() => onSuspend(org)}>
                            <PauseCircleIcon className="size-4" />
                            Suspender
                          </DropdownMenuItem>
                        )}
                        {canReactivate && (
                          <DropdownMenuItem onSelect={() => onReactivate(org)}>
                            <PlayCircleIcon className="size-4" />
                            Reactivar
                          </DropdownMenuItem>
                        )}
                        {canDelete && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              onSelect={() => onDelete(org)}
                            >
                              <Trash2Icon className="size-4" />
                              Eliminar
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {meta && (
        <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
          <p className="text-text-secondary text-sm">
            Página {meta.page} de {Math.max(meta.totalPages, 1)} · {meta.total}{' '}
            {meta.total === 1 ? 'organización' : 'organizaciones'}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={meta.page <= 1}
              onClick={() => onPageChange(meta.page - 1)}
            >
              <ChevronLeftIcon aria-hidden="true" className="size-4" />
              Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={meta.page >= meta.totalPages}
              onClick={() => onPageChange(meta.page + 1)}
            >
              Siguiente
              <ChevronRightIcon aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
