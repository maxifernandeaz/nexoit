import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { AlertCircleIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { MaintenanceTaskResponse } from '@/api/generated';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { useAuthStore } from '@/stores/auth.store';
import {
  useMaintenanceAssetOptions,
  useMaintenanceUserOptions,
  useUpdateMaintenanceTask,
} from '../hooks/use-maintenance';
import {
  formatMaintenanceFrequency,
  formatMaintenancePriority,
  isoUtcToDateTimeLocal,
} from '../lib/maintenance-formatters';
import {
  buildUpdateMaintenanceTaskPayload,
  editMaintenanceTaskFormSchema,
  MAINTENANCE_FREQUENCIES,
  MAINTENANCE_PRIORITIES,
  type EditMaintenanceTaskFormOutput,
  type EditMaintenanceTaskFormValues,
} from '../schemas/maintenance-schema';

export interface MaintenanceEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: MaintenanceTaskResponse | null;
  onUpdated?: (task: MaintenanceTaskResponse) => void;
}

export function MaintenanceEditDialog({
  open,
  onOpenChange,
  task,
  onUpdated,
}: MaintenanceEditDialogProps) {
  if (!open || !task) {
    return null;
  }

  return (
    <MaintenanceEditDialogContent
      key={task.id}
      onOpenChange={onOpenChange}
      task={task}
      onUpdated={onUpdated}
    />
  );
}

function MaintenanceEditDialogContent({
  onOpenChange,
  task,
  onUpdated,
}: Omit<MaintenanceEditDialogProps, 'open'> & {
  task: MaintenanceTaskResponse;
}) {
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);
  const updateMutation = useUpdateMaintenanceTask();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isMspAdmin = activeOrganization?.role === 'MSP_ADMIN';
  const mspOrgId =
    activeOrganization?.type === 'MSP'
      ? activeOrganization.id
      : (activeOrganization?.mspId ?? null);

  const canEditScheduledAt = task.status === 'SCHEDULED';

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<
    EditMaintenanceTaskFormValues,
    unknown,
    EditMaintenanceTaskFormOutput
  >({
    resolver: zodResolver(editMaintenanceTaskFormSchema),
    defaultValues: {
      title: task.title,
      description: task.description ?? '',
      priority: task.priority,
      frequency: task.frequency,
      scheduledAtLocal: isoUtcToDateTimeLocal(task.scheduledAt),
      assignedToId: task.assignedToId ?? '',
      assetId: task.assetId ?? '',
    },
  });

  const assetsQuery = useMaintenanceAssetOptions(
    { organizationId: task.organizationId, page: 1 },
    true,
  );

  // Solo MSP_ADMIN puede consultar GET /api/users; MSP_TECHNICIAN recibe 403.
  const technicianOptionsQuery = useMaintenanceUserOptions(
    { organizationId: mspOrgId, page: 1 },
    isMspAdmin && Boolean(mspOrgId),
  );

  const mspTechnicians = (technicianOptionsQuery.data?.items ?? []).filter(
    (member) =>
      member.membership.role === 'MSP_ADMIN' ||
      member.membership.role === 'MSP_TECHNICIAN',
  );

  const currentAssignedMissingFromList =
    isMspAdmin &&
    task.assignedTo &&
    !mspTechnicians.some((member) => member.id === task.assignedTo?.id);

  const currentAssetMissingFromList =
    task.asset &&
    !(assetsQuery.data?.items ?? []).some(
      (asset) => asset.id === task.asset?.id,
    );

  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null);

    const payload = buildUpdateMaintenanceTaskPayload(task, values);
    if (Object.keys(payload).length === 0) {
      toast.info('No se detectaron cambios para guardar.');
      onOpenChange(false);
      return;
    }

    try {
      const updated = await updateMutation.mutateAsync({
        id: task.id,
        payload,
      });
      toast.success(`Tarea ${updated.code} actualizada correctamente.`);
      onOpenChange(false);
      onUpdated?.(updated);
    } catch (error) {
      setSubmitError(formatApiErrorMessage(error));
    }
  });

  return (
    <Dialog open={true} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Editar tarea {task.code}</DialogTitle>
          <DialogDescription>
            Actualizá los datos generales, programación, técnico asignado o
            activo vinculado.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4">
          {submitError && (
            <Alert variant="destructive">
              <AlertCircleIcon className="size-4" />
              <AlertDescription>{submitError}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="maintenance-edit-title">Título *</Label>
            <Input id="maintenance-edit-title" {...register('title')} />
            {errors.title && (
              <p className="text-destructive text-xs">{errors.title.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="maintenance-edit-description">Descripción</Label>
            <textarea
              id="maintenance-edit-description"
              rows={3}
              className="border-border bg-bg-surface text-text-primary placeholder:text-text-secondary focus-visible:ring-ring w-full rounded-md border px-3 py-2 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
              {...register('description')}
            />
            {errors.description && (
              <p className="text-destructive text-xs">
                {errors.description.message}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="maintenance-edit-scheduled-at">
                Fecha y hora programada *
              </Label>
              <Input
                id="maintenance-edit-scheduled-at"
                type="datetime-local"
                disabled={!canEditScheduledAt}
                {...register('scheduledAtLocal')}
              />
              {!canEditScheduledAt && (
                <p className="text-text-secondary text-xs">
                  Solo se puede reprogramar la fecha cuando la tarea está en
                  estado Programada.
                </p>
              )}
              {errors.scheduledAtLocal && (
                <p className="text-destructive text-xs">
                  {errors.scheduledAtLocal.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="maintenance-edit-frequency">Frecuencia</Label>
              <select
                id="maintenance-edit-frequency"
                className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
                {...register('frequency')}
              >
                {MAINTENANCE_FREQUENCIES.map((item) => (
                  <option key={item} value={item}>
                    {formatMaintenanceFrequency(item)}
                  </option>
                ))}
              </select>
              {errors.frequency && (
                <p className="text-destructive text-xs">
                  {errors.frequency.message}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="maintenance-edit-priority">Prioridad</Label>
              <select
                id="maintenance-edit-priority"
                className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
                {...register('priority')}
              >
                {MAINTENANCE_PRIORITIES.map((item) => (
                  <option key={item} value={item}>
                    {formatMaintenancePriority(item)}
                  </option>
                ))}
              </select>
              {errors.priority && (
                <p className="text-destructive text-xs">
                  {errors.priority.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="maintenance-edit-assignee">
                Técnico asignado
              </Label>
              {isMspAdmin ? (
                <select
                  id="maintenance-edit-assignee"
                  disabled={technicianOptionsQuery.isLoading}
                  className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
                  {...register('assignedToId')}
                >
                  <option value="">Sin asignar</option>
                  {currentAssignedMissingFromList && task.assignedTo && (
                    <option value={task.assignedTo.id}>
                      {task.assignedTo.fullName}
                    </option>
                  )}
                  {mspTechnicians.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.fullName}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  id="maintenance-edit-assignee"
                  className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
                  {...register('assignedToId')}
                >
                  <option value="">Sin asignar</option>
                  {task.assignedTo && task.assignedTo.id !== user?.id && (
                    <option value={task.assignedTo.id}>
                      {task.assignedTo.fullName}
                    </option>
                  )}
                  {user && <option value={user.id}>Asignarme a mí</option>}
                </select>
              )}
              {errors.assignedToId && (
                <p className="text-destructive text-xs">
                  {errors.assignedToId.message}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="maintenance-edit-asset">Activo vinculado</Label>
            <select
              id="maintenance-edit-asset"
              disabled={assetsQuery.isLoading}
              className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
              {...register('assetId')}
            >
              <option value="">Sin activo vinculado</option>
              {currentAssetMissingFromList && task.asset && (
                <option value={task.asset.id}>
                  {task.asset.assetTag
                    ? `${task.asset.name} (${task.asset.assetTag})`
                    : task.asset.name}
                </option>
              )}
              {(assetsQuery.data?.items ?? []).map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.assetTag
                    ? `${asset.name} (${asset.assetTag})`
                    : asset.name}
                </option>
              ))}
            </select>
            {errors.assetId && (
              <p className="text-destructive text-xs">
                {errors.assetId.message}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={updateMutation.isPending}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Guardando...' : 'Guardar cambios'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
