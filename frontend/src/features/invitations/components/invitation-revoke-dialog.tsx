import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircleIcon } from 'lucide-react';
import { toast } from 'sonner';
import { isApiError, type ApiError } from '@/api/error-normalizer';
import type { InvitationResponse } from '@/api/generated';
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
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { getCurrentScopeKey, queryKeys } from '@/lib/query-keys';
import { formatRoleLabel } from '@/lib/role-labels';
import { useRevokeInvitation } from '../hooks/use-invitations';

function isInvitationStateConflict(error: ApiError): boolean {
  if (error.status !== 409) {
    return false;
  }

  const normalized = error.message.toLowerCase();
  return normalized.includes('aceptada') || normalized.includes('expir');
}

export interface InvitationRevokeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invitation: InvitationResponse | null;
  organizationName?: string;
}

export function InvitationRevokeDialog({
  open,
  onOpenChange,
  invitation,
  organizationName,
}: InvitationRevokeDialogProps) {
  if (!open || !invitation) {
    return null;
  }

  return (
    <InvitationRevokeDialogContent
      key={invitation.id}
      onOpenChange={onOpenChange}
      invitation={invitation}
      organizationName={organizationName}
    />
  );
}

function InvitationRevokeDialogContent({
  onOpenChange,
  invitation,
  organizationName,
}: Omit<InvitationRevokeDialogProps, 'open'> & {
  invitation: InvitationResponse;
  organizationName?: string;
}) {
  const queryClient = useQueryClient();
  const revokeMutation = useRevokeInvitation();
  const [actionError, setActionError] = useState<string | null>(null);

  const isPending = revokeMutation.isPending;

  const handleConfirm = async () => {
    setActionError(null);

    try {
      await revokeMutation.mutateAsync(invitation.id);
      toast.success('Invitación revocada correctamente');
      onOpenChange(false);
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        toast.error(error.message || 'Invitación no encontrada');
        await queryClient.invalidateQueries({
          queryKey: queryKeys.invitations.all(getCurrentScopeKey()),
        });
        onOpenChange(false);
        return;
      }

      if (isApiError(error) && isInvitationStateConflict(error)) {
        setActionError(formatApiErrorMessage(error));
        await queryClient.invalidateQueries({
          queryKey: queryKeys.invitations.all(getCurrentScopeKey()),
        });
        return;
      }

      setActionError(formatApiErrorMessage(error));
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isPending) {
          onOpenChange(false);
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Revocar invitación</DialogTitle>
          <DialogDescription>
            ¿Confirmás que querés revocar la invitación para{' '}
            <span className="font-medium">{invitation.email}</span>
            {organizationName ? ` en ${organizationName}` : ''} con rol{' '}
            <span className="font-medium">
              {formatRoleLabel(invitation.role)}
            </span>
            ?
          </DialogDescription>
        </DialogHeader>

        {actionError && (
          <Alert variant="destructive">
            <AlertCircleIcon className="size-4" />
            <AlertDescription>{actionError}</AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={() => onOpenChange(false)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={isPending}
            onClick={() => void handleConfirm()}
          >
            {isPending ? 'Revocando...' : 'Revocar invitación'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
