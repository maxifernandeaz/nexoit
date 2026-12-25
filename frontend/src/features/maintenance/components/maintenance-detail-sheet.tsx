import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircle2Icon,
  PencilIcon,
  PlayIcon,
  RotateCcwIcon,
  Trash2Icon,
  XCircleIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import type { MaintenanceTaskResponse } from '@/api/generated';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import {
  formatAssetCategory,
  formatAssetStatus,
} from '@/features/assets/lib/asset-formatters';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import {
  buildPermissionContext,
  canDeleteMaintenanceTask,
  canEditMaintenanceTask,
} from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import {
  useMaintenanceDetail,
  useUpdateMaintenanceTask,
} from '../hooks/use-maintenance';
import {
  formatMaintenanceDateTime,
  formatMaintenanceFrequency,
  formatMaintenancePriority,
  formatMaintenanceStatus,
  maintenancePriorityBadgeVariant,
  maintenanceStatusBadgeVariant,
} from '../lib/maintenance-formatters';

export interface MaintenanceDetailSheetProps {
  taskId: string | null;
  onOpenChange: (open: boolean) => void;
  onSelectTaskId?: (taskId: string) => void;
  onEdit: (task: MaintenanceTaskResponse) => void;
  onDelete: (task: MaintenanceTaskResponse) => void;
  onRequestComplete: (task: MaintenanceTaskResponse) => void;
  onRequestCancel: (task: MaintenanceTaskResponse) => void;
}

export function MaintenanceDetailSheet({
  taskId,
  onOpenChange,
  onSelectTaskId,
  onEdit,
  onDelete,
  onRequestComplete,
  onRequestCancel,
}: MaintenanceDetailSheetProps) {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const sessionCtx = buildPermissionContext({
    status,
    user,
    activeOrganization,
  });

  const detailQuery = useMaintenanceDetail(taskId);
  const updateMutation = useUpdateMaintenanceTask();

  const task = detailQuery.data ?? null;
  const canEdit = task ? canEditMaintenanceTask(sessionCtx, task) : false;
  const canDelete = task ? canDeleteMaintenanceTask(sessionCtx, task) : false;
  const isSuspended = task?.organization.status === 'SUSPENDED';
  const isTerminal =
    task?.status === 'COMPLETED' || task?.status === 'CANCELLED';

  const handleQuickStatusChange = async (
    nextStatus: 'IN_PROGRESS' | 'SCHEDULED',
  ) => {
    if (!task) {
      return;
    }

    try {
      const updated = await updateMutation.mutateAsync({
        id: task.id,
        payload: { status: nextStatus },
      });
      toast.success(
        nextStatus === 'IN_PROGRESS'
          ? `Tarea ${updated.code} iniciada.`
          : `Tarea ${updated.code} devuelta a estado programada.`,
      );
    } catch (error) {
      toast.error(formatApiErrorMessage(error));
    }
  };

  return (
    <Sheet open={Boolean(taskId)} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>
            {task ? `${task.code} · ${task.title}` : 'Detalle de mantenimiento'}
          </SheetTitle>
          <SheetDescription>
            Información operativa, programación y trazabilidad de la tarea.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-6">
          {detailQuery.isLoading && (
            <div className="space-y-3" aria-label="Cargando detalle de tarea">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          )}

          {detailQuery.isError && (
            <Alert variant="destructive">
              <AlertCircleIcon className="size-4" aria-hidden="true" />
              <AlertTitle>No pudimos cargar el detalle</AlertTitle>
              <AlertDescription className="flex flex-col gap-3">
                <span>{formatApiErrorMessage(detailQuery.error)}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-fit"
                  onClick={() => void detailQuery.refetch()}
                >
                  Reintentar
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {task && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={maintenanceStatusBadgeVariant(task.status)}>
                  {formatMaintenanceStatus(task.status)}
                </Badge>
                <Badge variant={maintenancePriorityBadgeVariant(task.priority)}>
                  Prioridad: {formatMaintenancePriority(task.priority)}
                </Badge>
                <Badge variant="outline">
                  {formatMaintenanceFrequency(task.frequency)}
                </Badge>
                {task.isOverdue && (
                  <Badge variant="danger">
                    <AlertTriangleIcon aria-hidden="true" />
                    Vencida
                  </Badge>
                )}
              </div>

              {isSuspended && (
                <Alert>
                  <AlertTriangleIcon className="size-4" aria-hidden="true" />
                  <AlertTitle>Organización suspendida</AlertTitle>
                  <AlertDescription>
                    La empresa cliente {task.organization.name} se encuentra
                    suspendida. La tarea está en modo de solo lectura.
                  </AlertDescription>
                </Alert>
              )}

              {isTerminal && !isSuspended && (
                <Alert>
                  <AlertDescription>
                    Tarea en estado terminal (
                    {formatMaintenanceStatus(task.status)}): no admite
                    modificaciones ni cambios de estado.
                  </AlertDescription>
                </Alert>
              )}

              {(canEdit || canDelete) && (
                <div className="flex flex-wrap items-center gap-2">
                  {canEdit && task.status === 'SCHEDULED' && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={updateMutation.isPending}
                      onClick={() =>
                        void handleQuickStatusChange('IN_PROGRESS')
                      }
                    >
                      <PlayIcon className="mr-1.5 size-4" aria-hidden="true" />
                      Iniciar tarea
                    </Button>
                  )}

                  {canEdit && task.status === 'IN_PROGRESS' && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={updateMutation.isPending}
                      onClick={() => void handleQuickStatusChange('SCHEDULED')}
                    >
                      <RotateCcwIcon
                        className="mr-1.5 size-4"
                        aria-hidden="true"
                      />
                      Volver a programada
                    </Button>
                  )}

                  {canEdit && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={updateMutation.isPending}
                        onClick={() => onRequestComplete(task)}
                      >
                        <CheckCircle2Icon
                          className="mr-1.5 size-4"
                          aria-hidden="true"
                        />
                        Completar
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={updateMutation.isPending}
                        onClick={() => onRequestCancel(task)}
                      >
                        <XCircleIcon
                          className="mr-1.5 size-4"
                          aria-hidden="true"
                        />
                        Cancelar
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onEdit(task)}
                      >
                        <PencilIcon
                          className="mr-1.5 size-4"
                          aria-hidden="true"
                        />
                        Editar
                      </Button>
                    </>
                  )}

                  {canDelete && (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => onDelete(task)}
                    >
                      <Trash2Icon
                        className="mr-1.5 size-4"
                        aria-hidden="true"
                      />
                      Eliminar
                    </Button>
                  )}
                </div>
              )}

              <Separator />

              <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-text-secondary text-xs font-medium">
                    Empresa cliente
                  </p>
                  <p className="text-text-primary mt-0.5 font-medium">
                    {task.organization.name}
                  </p>
                </div>

                <div>
                  <p className="text-text-secondary text-xs font-medium">
                    Técnico asignado
                  </p>
                  <p className="text-text-primary mt-0.5">
                    {task.assignedTo ? task.assignedTo.fullName : 'Sin asignar'}
                  </p>
                </div>

                <div>
                  <p className="text-text-secondary text-xs font-medium">
                    Fecha programada
                  </p>
                  <p className="text-text-primary mt-0.5">
                    {formatMaintenanceDateTime(task.scheduledAt)}
                  </p>
                </div>

                <div>
                  <p className="text-text-secondary text-xs font-medium">
                    Creado por
                  </p>
                  <p className="text-text-primary mt-0.5">
                    {task.createdBy.fullName}
                  </p>
                </div>

                <div>
                  <p className="text-text-secondary text-xs font-medium">
                    Activo vinculado
                  </p>
                  {task.asset ? (
                    <p className="text-text-primary mt-0.5">
                      {task.asset.name}
                      {task.asset.assetTag
                        ? ` (${task.asset.assetTag})`
                        : ''} · {formatAssetCategory(task.asset.category)} ·{' '}
                      {formatAssetStatus(task.asset.status)}
                    </p>
                  ) : (
                    <p className="text-text-secondary mt-0.5">Sin activo</p>
                  )}
                </div>

                <div>
                  <p className="text-text-secondary text-xs font-medium">
                    Última actualización
                  </p>
                  <p className="text-text-primary mt-0.5">
                    {formatMaintenanceDateTime(task.updatedAt)}
                  </p>
                </div>

                {task.startedAt && (
                  <div>
                    <p className="text-text-secondary text-xs font-medium">
                      Iniciada el
                    </p>
                    <p className="text-text-primary mt-0.5">
                      {formatMaintenanceDateTime(task.startedAt)}
                    </p>
                  </div>
                )}

                {task.completedAt && (
                  <div>
                    <p className="text-text-secondary text-xs font-medium">
                      Completada el
                    </p>
                    <p className="text-text-primary mt-0.5">
                      {formatMaintenanceDateTime(task.completedAt)}
                    </p>
                  </div>
                )}

                {task.cancelledAt && (
                  <div>
                    <p className="text-text-secondary text-xs font-medium">
                      Cancelada el
                    </p>
                    <p className="text-text-primary mt-0.5">
                      {formatMaintenanceDateTime(task.cancelledAt)}
                    </p>
                  </div>
                )}

                {task.previousTaskId && (
                  <div>
                    <p className="text-text-secondary text-xs font-medium">
                      Instancia previa (recurrencia)
                    </p>
                    {onSelectTaskId ? (
                      <button
                        type="button"
                        onClick={() => onSelectTaskId(task.previousTaskId!)}
                        className="text-primary mt-0.5 text-xs underline"
                      >
                        Ver tarea anterior
                      </button>
                    ) : (
                      <p className="text-text-secondary mt-0.5 font-mono text-xs">
                        {task.previousTaskId}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <Separator />

              <div className="space-y-2">
                <h3 className="text-text-primary text-sm font-semibold">
                  Descripción
                </h3>
                <p className="text-text-secondary text-sm whitespace-pre-wrap">
                  {task.description ?? 'Sin descripción registrada.'}
                </p>
              </div>

              {task.completionNotes && (
                <div className="border-status-active-border bg-status-active-bg/40 space-y-1.5 rounded-md border p-3">
                  <h3 className="text-status-active-text text-sm font-semibold">
                    Notas de cierre
                  </h3>
                  <p className="text-text-primary text-sm whitespace-pre-wrap">
                    {task.completionNotes}
                  </p>
                </div>
              )}

              {task.cancellationReason && (
                <div className="border-border bg-bg-muted space-y-1.5 rounded-md border p-3">
                  <h3 className="text-text-primary text-sm font-semibold">
                    Motivo de cancelación
                  </h3>
                  <p className="text-text-secondary text-sm whitespace-pre-wrap">
                    {task.cancellationReason}
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
