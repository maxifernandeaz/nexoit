import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircleIcon } from 'lucide-react';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import type { OrganizationResponse } from '@/api/generated';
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
import { getCurrentScopeKey, queryKeys } from '@/lib/query-keys';
import {
  useDeleteOrganization,
  useReactivateOrganization,
  useSuspendOrganization,
} from '../hooks/use-organizations';
import { formatOrganizationErrorMessage } from '../lib/organization-formatters';

export type OrganizationPendingAction =
  | { type: 'suspend'; organization: OrganizationResponse }
  | { type: 'reactivate'; organization: OrganizationResponse }
  | { type: 'delete'; organization: OrganizationResponse };

export interface OrganizationActionDialogsProps {
  pendingAction: OrganizationPendingAction | null;
  onClose: () => void;
  onDeleted?: (organizationId: string) => void;
  onNotFound?: () => void;
}

export function OrganizationActionDialogs({
  pendingAction,
  onClose,
  onDeleted,
  onNotFound,
}: OrganizationActionDialogsProps) {
  if (!pendingAction) {
    return null;
  }

  return (
    <OrganizationActionDialogContent
      key={`${pendingAction.type}:${pendingAction.organization.id}`}
      pendingAction={pendingAction}
      onClose={onClose}
      onDeleted={onDeleted}
      onNotFound={onNotFound}
    />
  );
}

function OrganizationActionDialogContent({
  pendingAction,
  onClose,
  onDeleted,
  onNotFound,
}: {
  pendingAction: OrganizationPendingAction;
  onClose: () => void;
  onDeleted?: (organizationId: string) => void;
  onNotFound?: () => void;
}) {
  const queryClient = useQueryClient();
  const suspendMutation = useSuspendOrganization();
  const reactivateMutation = useReactivateOrganization();
  const deleteMutation = useDeleteOrganization();

  const [confirmationSlug, setConfirmationSlug] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const isPending =
    suspendMutation.isPending ||
    reactivateMutation.isPending ||
    deleteMutation.isPending;

  const { type, organization } = pendingAction;
  const isDelete = type === 'delete';
  const isDeleteConfirmed = !isDelete || confirmationSlug === organization.slug;

  const handleConfirm = async () => {
    setActionError(null);

    try {
      if (type === 'suspend') {
        await suspendMutation.mutateAsync(organization.id);
        toast.success('Organización suspendida correctamente');
        onClose();
        return;
      }

      if (type === 'reactivate') {
        await reactivateMutation.mutateAsync(organization.id);
        toast.success('Organización reactivada correctamente');
        onClose();
        return;
      }

      await deleteMutation.mutateAsync(organization.id);
      toast.success('Organización eliminada correctamente');
      onClose();
      onDeleted?.(organization.id);
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        toast.error(error.message || 'Organización no encontrada');
        await queryClient.invalidateQueries({
          queryKey: queryKeys.organizations.all(getCurrentScopeKey()),
        });
        onClose();
        onNotFound?.();
        return;
      }

      setActionError(formatOrganizationErrorMessage(error));
    }
  };

  const title =
    type === 'suspend'
      ? 'Suspender organización'
      : type === 'reactivate'
        ? 'Reactivar organización'
        : 'Eliminar organización';

  const description =
    type === 'suspend'
      ? `¿Querés suspender a "${organization.name}"? Los usuarios perderán acceso operativo hasta que sea reactivada.`
      : type === 'reactivate'
        ? `¿Querés reactivar a "${organization.name}" para restablecer su estado activo?`
        : `Esta acción realizará la baja lógica de "${organization.name}". Para confirmar, escribí el slug exacto de la organización.`;

  const confirmLabel =
    type === 'suspend'
      ? isPending
        ? 'Suspendiendo...'
        : 'Suspender'
      : type === 'reactivate'
        ? isPending
          ? 'Reactivando...'
          : 'Reactivar'
        : isPending
          ? 'Eliminando...'
          : 'Eliminar organización';

  return (
    <Dialog
      open={Boolean(pendingAction)}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isPending) {
          onClose();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {actionError && (
          <Alert variant="destructive">
            <AlertCircleIcon className="size-4" />
            <AlertDescription>{actionError}</AlertDescription>
          </Alert>
        )}

        {isDelete && (
          <div className="space-y-1.5">
            <Label htmlFor="delete-organization-confirm-slug">
              Escribí{' '}
              <code className="font-mono font-semibold">
                {organization.slug}
              </code>{' '}
              para confirmar
            </Label>
            <Input
              id="delete-organization-confirm-slug"
              value={confirmationSlug}
              onChange={(event) => setConfirmationSlug(event.target.value)}
              placeholder={organization.slug}
              disabled={isPending}
              autoComplete="off"
            />
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={onClose}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant={type === 'reactivate' ? 'default' : 'destructive'}
            disabled={isPending || !isDeleteConfirmed}
            onClick={() => void handleConfirm()}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
