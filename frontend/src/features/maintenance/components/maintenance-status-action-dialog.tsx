import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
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
import { Label } from '@/components/ui/label';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { useUpdateMaintenanceTask } from '../hooks/use-maintenance';
import {
  cancelMaintenanceTaskSchema,
  completeMaintenanceTaskSchema,
  type CancelMaintenanceTaskFormValues,
  type CompleteMaintenanceTaskFormValues,
} from '../schemas/maintenance-schema';

export type MaintenanceStatusActionMode = 'complete' | 'cancel';

export interface MaintenanceStatusActionDialogProps {
  task: MaintenanceTaskResponse | null;
  mode: MaintenanceStatusActionMode | null;
  onOpenChange: (open: boolean) => void;
  onSuccess?: (updated: MaintenanceTaskResponse) => void;
}

export function MaintenanceStatusActionDialog({
  task,
  mode,
  onOpenChange,
  onSuccess,
}: MaintenanceStatusActionDialogProps) {
  if (!task || !mode) {
    return null;
  }

  return (
    <MaintenanceStatusActionDialogContent
      key={`${task.id}:${mode}`}
      task={task}
      mode={mode}
      onOpenChange={onOpenChange}
      onSuccess={onSuccess}
    />
  );
}

function MaintenanceStatusActionDialogContent({
  task,
  mode,
  onOpenChange,
  onSuccess,
}: {
  task: MaintenanceTaskResponse;
  mode: MaintenanceStatusActionMode;
  onOpenChange: (open: boolean) => void;
  onSuccess?: (updated: MaintenanceTaskResponse) => void;
}) {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const updateMutation = useUpdateMaintenanceTask();

  const isComplete = mode === 'complete';

  const completeForm = useForm<
    CompleteMaintenanceTaskFormValues,
    unknown,
    { completionNotes: string | null }
  >({
    resolver: zodResolver(completeMaintenanceTaskSchema),
    defaultValues: { completionNotes: '' },
  });

  const cancelForm = useForm<
    CancelMaintenanceTaskFormValues,
    unknown,
    { cancellationReason: string | null }
  >({
    resolver: zodResolver(cancelMaintenanceTaskSchema),
    defaultValues: { cancellationReason: '' },
  });

  const handleClose = (open: boolean) => {
    if (!open && !updateMutation.isPending) {
      onOpenChange(false);
    }
  };

  const handleCompleteSubmit = completeForm.handleSubmit(async (values) => {
    setSubmitError(null);

    try {
      const updated = await updateMutation.mutateAsync({
        id: task.id,
        payload: {
          status: 'COMPLETED',
          ...(values.completionNotes !== null
            ? { completionNotes: values.completionNotes }
            : {}),
        },
      });

      toast.success(`Tarea ${updated.code} marcada como completada.`);
      if (task.frequency !== 'NONE') {
        toast.info(
          'Se programó automáticamente la siguiente instancia recurrente.',
        );
      }

      onOpenChange(false);
      onSuccess?.(updated);
    } catch (error) {
      setSubmitError(formatApiErrorMessage(error));
    }
  });

  const handleCancelSubmit = cancelForm.handleSubmit(async (values) => {
    setSubmitError(null);

    try {
      const updated = await updateMutation.mutateAsync({
        id: task.id,
        payload: {
          status: 'CANCELLED',
          ...(values.cancellationReason !== null
            ? { cancellationReason: values.cancellationReason }
            : {}),
        },
      });

      toast.success(`Tarea ${updated.code} cancelada.`);
      onOpenChange(false);
      onSuccess?.(updated);
    } catch (error) {
      setSubmitError(formatApiErrorMessage(error));
    }
  });

  return (
    <Dialog open={true} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isComplete
              ? `Completar tarea ${task.code}`
              : `Cancelar tarea ${task.code}`}
          </DialogTitle>
          <DialogDescription>
            {isComplete
              ? 'Esta acción marca la tarea como completada de forma definitiva. Si es recurrente, se generará la siguiente instancia programada.'
              : 'Esta acción cancela la tarea de forma definitiva. Podés registrar el motivo de la cancelación.'}
          </DialogDescription>
        </DialogHeader>

        {submitError && (
          <Alert variant="destructive">
            <AlertDescription>{submitError}</AlertDescription>
          </Alert>
        )}

        {isComplete ? (
          <form onSubmit={handleCompleteSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="maintenance-completion-notes">
                Notas de cierre (opcional)
              </Label>
              <textarea
                id="maintenance-completion-notes"
                rows={4}
                placeholder="Detalle de verificaciones o tareas realizadas..."
                className="border-border bg-bg-surface text-text-primary placeholder:text-text-secondary focus-visible:ring-ring w-full rounded-md border px-3 py-2 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
                {...completeForm.register('completionNotes')}
              />
              {completeForm.formState.errors.completionNotes && (
                <p className="text-destructive text-xs">
                  {completeForm.formState.errors.completionNotes.message}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleClose(false)}
                disabled={updateMutation.isPending}
              >
                Volver
              </Button>
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending
                  ? 'Guardando...'
                  : 'Confirmar cierre'}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <form onSubmit={handleCancelSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="maintenance-cancellation-reason">
                Motivo de cancelación (opcional)
              </Label>
              <textarea
                id="maintenance-cancellation-reason"
                rows={4}
                placeholder="Motivo por el cual se cancela la tarea..."
                className="border-border bg-bg-surface text-text-primary placeholder:text-text-secondary focus-visible:ring-ring w-full rounded-md border px-3 py-2 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
                {...cancelForm.register('cancellationReason')}
              />
              {cancelForm.formState.errors.cancellationReason && (
                <p className="text-destructive text-xs">
                  {cancelForm.formState.errors.cancellationReason.message}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleClose(false)}
                disabled={updateMutation.isPending}
              >
                Volver
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={updateMutation.isPending}
              >
                {updateMutation.isPending
                  ? 'Cancelando...'
                  : 'Confirmar cancelación'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
