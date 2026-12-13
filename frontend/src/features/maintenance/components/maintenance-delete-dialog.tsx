import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircleIcon } from 'lucide-react';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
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
import { getCurrentScopeKey, queryKeys } from '@/lib/query-keys';
import { useDeleteMaintenanceTask } from '../hooks/use-maintenance';

export interface MaintenanceDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: MaintenanceTaskResponse | null;
  onDeleted?: (taskId: string) => void;
}

export function MaintenanceDeleteDialog({
  open,
  onOpenChange,
  task,
  onDeleted,
}: MaintenanceDeleteDialogProps) {
  if (!open || !task) {
    return null;
  }

  return (
    <MaintenanceDeleteDialogContent
      key={task.id}
      onOpenChange={onOpenChange}
      task={task}
      onDeleted={onDeleted}
    />
  );
}

function MaintenanceDeleteDialogContent({
  onOpenChange,
  task,
  onDeleted,
}: Omit<MaintenanceDeleteDialogProps, 'open'> & {
  task: MaintenanceTaskResponse;
}) {
  const queryClient = useQueryClient();
  const deleteMutation = useDeleteMaintenanceTask();

  const [confirmation, setConfirmation] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const expectedConfirmation = task.code;
  const isPending = deleteMutation.isPending;
  const isConfirmed = confirmation.trim() === expectedConfirmation;

  const handleConfirm = async () => {
    setActionError(null);

    try {
      await deleteMutation.mutateAsync(task.id);
      toast.success(`Tarea ${task.code} eliminada correctamente.`);
      onOpenChange(false);
      onDeleted?.(task.id);
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        const scopeKey = getCurrentScopeKey();
        queryClient.removeQueries({
          queryKey: queryKeys.maintenance.detail(scopeKey, task.id),
        });
        await queryClient.invalidateQueries({
          queryKey: queryKeys.maintenance.all(scopeKey),
        });
        toast.info('La tarea ya no existe o fue eliminada previamente.');
        onOpenChange(false);
        onDeleted?.(task.id);
        return;
      }

      setActionError(formatApiErrorMessage(error));
    }
  };

  return (
    <Dialog open={true} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Eliminar tarea {task.code}</DialogTitle>
          <DialogDescription>
            Esta acción realiza una baja lógica de la tarea «{task.title}»,
            preservando el histórico y sin reutilizar su numeración.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {actionError && (
            <Alert variant="destructive">
              <AlertCircleIcon className="size-4" />
              <AlertDescription>{actionError}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <Label htmlFor="maintenance-delete-confirmation">
              Escribí{' '}
              <span className="font-mono font-semibold">
                {expectedConfirmation}
              </span>{' '}
              para confirmar
            </Label>
            <Input
              id="maintenance-delete-confirmation"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              placeholder={expectedConfirmation}
              autoComplete="off"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => void handleConfirm()}
            disabled={!isConfirmed || isPending}
          >
            {isPending ? 'Eliminando...' : 'Eliminar tarea'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
