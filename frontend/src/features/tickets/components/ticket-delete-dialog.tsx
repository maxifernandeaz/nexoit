import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircleIcon } from 'lucide-react';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import type { TicketResponse } from '@/api/generated';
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
import { useDeleteTicket } from '../hooks/use-tickets';

export interface TicketDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ticket: TicketResponse | null;
  onDeleted?: (ticketId: string) => void;
}

export function TicketDeleteDialog({
  open,
  onOpenChange,
  ticket,
  onDeleted,
}: TicketDeleteDialogProps) {
  if (!open || !ticket) {
    return null;
  }

  return (
    <TicketDeleteDialogContent
      key={ticket.id}
      onOpenChange={onOpenChange}
      ticket={ticket}
      onDeleted={onDeleted}
    />
  );
}

function TicketDeleteDialogContent({
  onOpenChange,
  ticket,
  onDeleted,
}: Omit<TicketDeleteDialogProps, 'open'> & {
  ticket: TicketResponse;
}) {
  const queryClient = useQueryClient();
  const deleteMutation = useDeleteTicket();

  const [confirmation, setConfirmation] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const expectedConfirmation = ticket.code;
  const isPending = deleteMutation.isPending;
  const isConfirmed = confirmation.trim() === expectedConfirmation;

  const handleConfirm = async () => {
    setActionError(null);

    try {
      await deleteMutation.mutateAsync(ticket.id);
      toast.success(`Ticket ${ticket.code} eliminado correctamente.`);
      onOpenChange(false);
      onDeleted?.(ticket.id);
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        const scopeKey = getCurrentScopeKey();
        queryClient.removeQueries({
          queryKey: queryKeys.tickets.detail(scopeKey, ticket.id),
        });
        await queryClient.invalidateQueries({
          queryKey: queryKeys.tickets.all(scopeKey),
        });
        toast.info('El ticket ya no existe o fue eliminado previamente.');
        onOpenChange(false);
        onDeleted?.(ticket.id);
        return;
      }

      setActionError(formatApiErrorMessage(error));
    }
  };

  return (
    <Dialog open={true} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Eliminar ticket {ticket.code}</DialogTitle>
          <DialogDescription>
            Esta acción realiza una baja lógica del ticket «{ticket.title}»,
            preservando sus comentarios históricos y sin reutilizar la
            numeración.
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
            <Label htmlFor="ticket-delete-confirmation">
              Escribí{' '}
              <span className="font-mono font-semibold">
                {expectedConfirmation}
              </span>{' '}
              para confirmar
            </Label>
            <Input
              id="ticket-delete-confirmation"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              placeholder={expectedConfirmation}
              autoComplete="off"
              disabled={isPending}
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
            {isPending ? 'Eliminando...' : 'Eliminar ticket'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
