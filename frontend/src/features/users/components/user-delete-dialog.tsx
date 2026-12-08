import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircleIcon } from 'lucide-react';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import type { UserMemberResponse } from '@/api/generated';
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
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { getCurrentScopeKey, queryKeys } from '@/lib/query-keys';
import { useDeleteUser } from '../hooks/use-users';

export interface UserDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  member: UserMemberResponse | null;
  organization: TargetOrganizationContext | null;
  onDeleted?: (memberId: string) => void;
}

export function UserDeleteDialog({
  open,
  onOpenChange,
  member,
  organization,
  onDeleted,
}: UserDeleteDialogProps) {
  if (!open || !member || !organization) {
    return null;
  }

  return (
    <UserDeleteDialogContent
      key={member.id}
      onOpenChange={onOpenChange}
      member={member}
      organization={organization}
      onDeleted={onDeleted}
    />
  );
}

function UserDeleteDialogContent({
  onOpenChange,
  member,
  organization,
  onDeleted,
}: Omit<UserDeleteDialogProps, 'open'> & {
  member: UserMemberResponse;
  organization: TargetOrganizationContext;
}) {
  const queryClient = useQueryClient();
  const deleteMutation = useDeleteUser();

  const [confirmation, setConfirmation] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const isPending = deleteMutation.isPending;
  const isConfirmed = confirmation === member.email;

  const handleConfirm = async () => {
    setActionError(null);

    try {
      await deleteMutation.mutateAsync({
        id: member.id,
        organizationId: organization.id,
      });
      toast.success('Usuario eliminado correctamente');
      onOpenChange(false);
      onDeleted?.(member.id);
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        toast.error(error.message || 'Usuario no encontrado');
        await queryClient.invalidateQueries({
          queryKey: queryKeys.users.all(getCurrentScopeKey()),
        });
        onOpenChange(false);
        onDeleted?.(member.id);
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
          <DialogTitle>Dar de baja usuario</DialogTitle>
          <DialogDescription>
            Esta acción realizará la baja lógica de {member.fullName} (
            {member.email}) en la organización seleccionada. Para confirmar,
            escribí el email exacto del usuario.
          </DialogDescription>
        </DialogHeader>

        {actionError && (
          <Alert variant="destructive">
            <AlertCircleIcon className="size-4" />
            <AlertDescription>{actionError}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="delete-user-confirm-email">
            Escribí{' '}
            <code className="font-mono font-semibold">{member.email}</code> para
            confirmar
          </Label>
          <Input
            id="delete-user-confirm-email"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            placeholder={member.email}
            disabled={isPending}
            autoComplete="off"
          />
        </div>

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
            disabled={isPending || !isConfirmed}
            onClick={() => void handleConfirm()}
          >
            {isPending ? 'Eliminando...' : 'Eliminar usuario'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
