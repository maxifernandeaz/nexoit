import { useState } from 'react';
import { CopyIcon, Link2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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

export interface InvitationTokenDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: string | null;
}

export function InvitationTokenDialog({
  open,
  onOpenChange,
  token,
}: InvitationTokenDialogProps) {
  const [copying, setCopying] = useState(false);

  const invitationLink = token
    ? `${window.location.origin}${ROUTE_PATHS.INVITATIONS_ACCEPT}#token=${token}`
    : '';

  const handleCopyToken = async () => {
    if (!token) {
      return;
    }

    try {
      setCopying(true);
      await navigator.clipboard.writeText(token);
      toast.success('Token copiado');
    } catch {
      toast.error('No se pudo copiar el token');
    } finally {
      setCopying(false);
    }
  };

  const handleCopyLink = async () => {
    if (!invitationLink) {
      return;
    }

    try {
      setCopying(true);
      await navigator.clipboard.writeText(invitationLink);
      toast.success('Enlace copiado');
    } catch {
      toast.error('No se pudo copiar el enlace');
    } finally {
      setCopying(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invitación creada</DialogTitle>
          <DialogDescription>
            Compartí este enlace o token de forma segura con la persona
            invitada.
          </DialogDescription>
        </DialogHeader>

        <Alert variant="warning">
          <AlertTitle>Este token no se volverá a mostrar</AlertTitle>
          <AlertDescription>
            Guardalo en un lugar seguro. Si lo perdés, deberás crear una nueva
            invitación.
          </AlertDescription>
        </Alert>

        <div className="space-y-1.5">
          <Label htmlFor="invitation-token">Token de invitación</Label>
          <div className="flex items-center gap-2">
            <Input
              id="invitation-token"
              readOnly
              value={token ?? ''}
              className="font-mono text-xs"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={!token || copying}
              aria-label="Copiar token"
              onClick={handleCopyToken}
            >
              <CopyIcon className="size-4" />
            </Button>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button
            type="button"
            variant="outline"
            disabled={!token || copying}
            onClick={handleCopyLink}
          >
            <Link2Icon className="size-4" aria-hidden="true" />
            Copiar enlace
          </Button>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
