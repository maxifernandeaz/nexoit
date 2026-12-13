import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircle2Icon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  RotateCcwIcon,
  Trash2Icon,
  WrenchIcon,
  XCircleIcon,
} from 'lucide-react';
import type {
  MaintenanceTaskListMeta,
  MaintenanceTaskResponse,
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
import { formatApiErrorMessage } from '@/lib/format-api-error';
import {
  buildPermissionContext,
  canDeleteMaintenanceTask,
  canEditMaintenanceTask,
  canViewMaintenanceTask,
} from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import {
  formatMaintenanceDateTime,
  formatMaintenanceFrequency,
  formatMaintenancePriority,
  formatMaintenanceStatus,
  maintenancePriorityBadgeVariant,
  maintenanceStatusBadgeVariant,
} from '../lib/maintenance-formatters';

export interface MaintenanceTableProps {
  items: MaintenanceTaskResponse[];
  meta: MaintenanceTaskListMeta | undefined;
  page: number;
  isMspSession: boolean;
  hasActiveFilters: boolean;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  isMutatingStatus?: boolean;
  onRetry: () => void;
  onPageChange: (nextPage: number) => void;
  onResetToFirstPage: () => void;
  onViewDetail: (task: MaintenanceTaskResponse) => void;
  onEdit: (task: MaintenanceTaskResponse) => void;
  onDelete: (task: MaintenanceTaskResponse) => void;
  onStartTask: (task: MaintenanceTaskResponse) => void;
  onReturnToScheduled: (task: MaintenanceTaskResponse) => void;
  onRequestComplete: (task: MaintenanceTaskResponse) => void;
  onRequestCancel: (task: MaintenanceTaskResponse) => void;
}

export function MaintenanceTable({
  items,
  meta,
  page,
  isMspSession,
  hasActiveFilters,
  isLoading,
  isError,
  error,
  isMutatingStatus = false,
  onRetry,
  onPageChange,
  onResetToFirstPage,
  onViewDetail,
  onEdit,
  onDelete,
  onStartTask,
  onReturnToScheduled,
  onRequestComplete,
  onRequestCancel,
}: MaintenanceTableProps) {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const sessionCtx = buildPermissionContext({
    status,
    user,
    activeOrganization,
  });

  if (isLoading) {
    return (
      <div
        aria-label="Cargando tareas de mantenimiento"
        className="border-border bg-bg-surface space-y-3 rounded-lg border p-4 shadow-xs"
      >
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="flex items-center justify-between gap-4">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-5 w-52" />
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-8 w-8" />
          </div>
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <Alert variant="destructive">
        <AlertCircleIcon className="size-4" aria-hidden="true" />
        <AlertTitle>No pudimos cargar las tareas de mantenimiento</AlertTitle>
        <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span>{formatApiErrorMessage(error)}</span>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Reintentar
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const totalPages = meta?.totalPages ?? 0;
  const total = meta?.total ?? items.length;
  const isOutOfRangePage = page > 1 && total > 0 && items.length === 0;

  if (isOutOfRangePage) {
    return (
      <div className="border-border bg-bg-surface flex flex-col items-center justify-center gap-3 rounded-lg border px-6 py-12 text-center shadow-xs">
        <WrenchIcon className="text-text-muted size-8" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-text-primary text-sm font-medium">
            No hay tareas en la página {page}
          </p>
          <p className="text-text-muted text-sm">
            La consulta tiene {total} tarea{total === 1 ? '' : 's'} en páginas
            anteriores.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onResetToFirstPage}
        >
          Volver a la página 1
        </Button>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="border-border bg-bg-surface flex flex-col items-center justify-center gap-2 rounded-lg border px-6 py-12 text-center shadow-xs">
        <WrenchIcon className="text-text-muted size-8" aria-hidden="true" />
        <p className="text-text-primary text-sm font-medium">
          {hasActiveFilters
            ? 'No encontramos tareas con los filtros aplicados'
            : 'Todavía no hay tareas de mantenimiento registradas'}
        </p>
        <p className="text-text-muted max-w-md text-sm">
          {hasActiveFilters
            ? 'Probá ajustando o limpiando los filtros para ver más resultados.'
            : 'Cuando se programen tareas de mantenimiento preventivo aparecerán ordenadas por fecha aquí.'}
        </p>
      </div>
    );
  }

  return (
    <div className="border-border bg-bg-surface overflow-hidden rounded-lg border shadow-xs">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Código</TableHead>
              <TableHead>Título</TableHead>
              {isMspSession && <TableHead>Cliente</TableHead>}
              <TableHead>Estado</TableHead>
              <TableHead>Prioridad</TableHead>
              <TableHead>Frecuencia</TableHead>
              <TableHead>Programada</TableHead>
              <TableHead>Asignado</TableHead>
              <TableHead>Activo</TableHead>
              <TableHead className="text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((task) => {
              const canView = canViewMaintenanceTask(sessionCtx, task);
              const canEdit = canEditMaintenanceTask(sessionCtx, task);
              const canDelete = canDeleteMaintenanceTask(sessionCtx, task);
              const isSuspendedClient =
                task.organization.status === 'SUSPENDED';

              return (
                <TableRow key={task.id}>
                  <TableCell className="font-mono text-xs font-semibold whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onViewDetail(task)}
                      className="text-primary hover:underline focus-visible:underline focus-visible:outline-none"
                    >
                      {task.code}
                    </button>
                  </TableCell>
                  <TableCell className="max-w-xs">
                    <div className="flex flex-col gap-1">
                      <button
                        type="button"
                        onClick={() => onViewDetail(task)}
                        className="text-text-primary truncate text-left font-medium hover:underline focus-visible:underline focus-visible:outline-none"
                        title={task.title}
                      >
                        {task.title}
                      </button>
                      {task.isOverdue && (
                        <Badge variant="danger" className="w-fit">
                          <AlertTriangleIcon aria-hidden="true" />
                          Vencida
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  {isMspSession && (
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="text-text-primary text-sm">
                          {task.organization.name}
                        </span>
                        {isSuspendedClient && (
                          <Badge variant="warning">Suspendida</Badge>
                        )}
                      </div>
                    </TableCell>
                  )}
                  <TableCell className="whitespace-nowrap">
                    <Badge variant={maintenanceStatusBadgeVariant(task.status)}>
                      {formatMaintenanceStatus(task.status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Badge
                      variant={maintenancePriorityBadgeVariant(task.priority)}
                    >
                      {formatMaintenancePriority(task.priority)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-text-secondary text-sm whitespace-nowrap">
                    {formatMaintenanceFrequency(task.frequency)}
                  </TableCell>
                  <TableCell className="text-text-secondary text-sm whitespace-nowrap">
                    {formatMaintenanceDateTime(task.scheduledAt)}
                  </TableCell>
                  <TableCell className="text-text-secondary text-sm whitespace-nowrap">
                    {task.assignedTo ? task.assignedTo.fullName : 'Sin asignar'}
                  </TableCell>
                  <TableCell className="text-text-secondary max-w-[180px] truncate text-sm">
                    {task.asset
                      ? task.asset.assetTag
                        ? `${task.asset.name} (${task.asset.assetTag})`
                        : task.asset.name
                      : '—'}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Acciones para ${task.code}`}
                        >
                          <MoreHorizontalIcon className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {canView && (
                          <DropdownMenuItem onClick={() => onViewDetail(task)}>
                            <EyeIcon className="mr-2 size-4" />
                            Ver detalle
                          </DropdownMenuItem>
                        )}

                        {canEdit && (
                          <>
                            <DropdownMenuSeparator />
                            {task.status === 'SCHEDULED' && (
                              <DropdownMenuItem
                                disabled={isMutatingStatus}
                                onClick={() => onStartTask(task)}
                              >
                                <PlayIcon className="mr-2 size-4" />
                                Iniciar tarea
                              </DropdownMenuItem>
                            )}
                            {task.status === 'IN_PROGRESS' && (
                              <DropdownMenuItem
                                disabled={isMutatingStatus}
                                onClick={() => onReturnToScheduled(task)}
                              >
                                <RotateCcwIcon className="mr-2 size-4" />
                                Volver a programada
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              disabled={isMutatingStatus}
                              onClick={() => onRequestComplete(task)}
                            >
                              <CheckCircle2Icon className="mr-2 size-4" />
                              Completar
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              disabled={isMutatingStatus}
                              onClick={() => onRequestCancel(task)}
                            >
                              <XCircleIcon className="mr-2 size-4" />
                              Cancelar
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => onEdit(task)}>
                              <PencilIcon className="mr-2 size-4" />
                              Editar
                            </DropdownMenuItem>
                          </>
                        )}

                        {canDelete && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => onDelete(task)}
                            >
                              <Trash2Icon className="mr-2 size-4" />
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

      <div className="border-border flex flex-col items-center justify-between gap-3 border-t px-4 py-3 sm:flex-row">
        <p className="text-text-muted text-xs">
          Página {meta?.page ?? page} de {Math.max(totalPages, 1)} · {total}{' '}
          tarea{total === 1 ? '' : 's'}
        </p>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeftIcon className="mr-1 size-4" aria-hidden="true" />
            Anterior
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={totalPages === 0 || page >= totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            Siguiente
            <ChevronRightIcon className="ml-1 size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}
