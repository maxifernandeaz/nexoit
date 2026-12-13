import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircleIcon } from 'lucide-react';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import type { AssetResponse } from '@/api/generated';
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
import { useDeleteAsset } from '../hooks/use-assets';

export interface AssetDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  asset: AssetResponse | null;
  onDeleted?: (assetId: string) => void;
}

export function AssetDeleteDialog({
  open,
  onOpenChange,
  asset,
  onDeleted,
}: AssetDeleteDialogProps) {
  if (!open || !asset) {
    return null;
  }

  return (
    <AssetDeleteDialogContent
      key={asset.id}
      onOpenChange={onOpenChange}
      asset={asset}
      onDeleted={onDeleted}
    />
  );
}

function AssetDeleteDialogContent({
  onOpenChange,
  asset,
  onDeleted,
}: Omit<AssetDeleteDialogProps, 'open'> & {
  asset: AssetResponse;
}) {
  const queryClient = useQueryClient();
  const deleteMutation = useDeleteAsset();

  const [confirmation, setConfirmation] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const expectedConfirmation = asset.assetTag?.trim() || asset.name;
  const confirmationKind = asset.assetTag?.trim()
    ? 'la etiqueta exacta del activo'
    : 'el nombre exacto del activo';

  const isPending = deleteMutation.isPending;
  const isConfirmed = confirmation === expectedConfirmation;

  const handleConfirm = async () => {
    setActionError(null);

    try {
      await deleteMutation.mutateAsync(asset.id);
      toast.success('Activo eliminado correctamente');
      onOpenChange(false);
      onDeleted?.(asset.id);
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        toast.error(error.message || 'Activo no encontrado');
        await queryClient.invalidateQueries({
          queryKey: queryKeys.assets.all(getCurrentScopeKey()),
        });
        onOpenChange(false);
        onDeleted?.(asset.id);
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
          <DialogTitle>Dar de baja activo</DialogTitle>
          <DialogDescription>
            Esta acción realizará la baja lógica de {asset.name}
            {asset.assetTag ? ` (${asset.assetTag})` : ''}. Para confirmar,
            escribí {confirmationKind}.
          </DialogDescription>
        </DialogHeader>

        {actionError && (
          <Alert variant="destructive">
            <AlertCircleIcon className="size-4" />
            <AlertDescription>{actionError}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="delete-asset-confirm">
            Escribí{' '}
            <code className="font-mono font-semibold">
              {expectedConfirmation}
            </code>{' '}
            para confirmar
          </Label>
          <Input
            id="delete-asset-confirm"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            placeholder={expectedConfirmation}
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
            {isPending ? 'Eliminando...' : 'Eliminar activo'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
