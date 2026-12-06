import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  PauseCircleIcon,
  PencilIcon,
  PlayCircleIcon,
  Trash2Icon,
} from 'lucide-react';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import type { OrganizationResponse } from '@/api/generated';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { getCurrentScopeKey, queryKeys } from '@/lib/query-keys';
import { buildPermissionContext, can } from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import { useOrganizationDetail } from '../hooks/use-organizations';
import {
  formatOrganizationDate,
  formatOrganizationErrorMessage,
} from '../lib/organization-formatters';

export interface OrganizationDetailSheetProps {
  organizationId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (organization: OrganizationResponse) => void;
  onSuspend: (organization: OrganizationResponse) => void;
  onReactivate: (organization: OrganizationResponse) => void;
  onDelete: (organization: OrganizationResponse) => void;
}

export function OrganizationDetailSheet({
  organizationId,
  open,
  onOpenChange,
  onEdit,
  onSuspend,
  onReactivate,
  onDelete,
}: OrganizationDetailSheetProps) {
  const queryClient = useQueryClient();
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const detailQuery = useOrganizationDetail(open ? organizationId : null);

  useEffect(() => {
    if (!open || !detailQuery.isError) {
      return;
    }

    if (isApiError(detailQuery.error) && detailQuery.error.status === 404) {
      toast.error(detailQuery.error.message || 'Organización no encontrada');
      void queryClient.invalidateQueries({
        queryKey: queryKeys.organizations.all(getCurrentScopeKey()),
      });
      onOpenChange(false);
    }
  }, [open, detailQuery.isError, detailQuery.error, queryClient, onOpenChange]);

  const organization = detailQuery.data ?? null;

  const targetCtx = organization
    ? buildPermissionContext(
        { status, user, activeOrganization },
        {
          id: organization.id,
          type: organization.type,
          status: organization.status,
        },
      )
    : null;

  const canEdit = targetCtx ? can(targetCtx, 'organizations', 'edit') : false;
  const canSuspend = targetCtx
    ? can(targetCtx, 'organizations', 'suspend')
    : false;
  const canReactivate = targetCtx
    ? can(targetCtx, 'organizations', 'reactivate')
    : false;
  const canDelete = targetCtx
    ? can(targetCtx, 'organizations', 'delete')
    : false;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Detalle de organización</SheetTitle>
          <SheetDescription>
            Información general y acciones disponibles según tus permisos.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-4">
          {detailQuery.isLoading && (
            <div className="space-y-3" aria-label="Cargando detalle">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-20 w-full" />
            </div>
          )}

          {detailQuery.isError &&
            !(
              isApiError(detailQuery.error) && detailQuery.error.status === 404
            ) && (
              <Alert variant="destructive">
                <AlertCircleIcon className="size-4" />
                <AlertTitle>Error al cargar el detalle</AlertTitle>
                <AlertDescription className="mt-2 space-y-2">
                  <p>{formatOrganizationErrorMessage(detailQuery.error)}</p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => detailQuery.refetch()}
                  >
                    Reintentar
                  </Button>
                </AlertDescription>
              </Alert>
            )}

          {organization && (
            <>
              {organization.status === 'SUSPENDED' && (
                <Alert variant="warning">
                  <AlertTriangleIcon className="size-4" />
                  <AlertTitle>Organización suspendida</AlertTitle>
                  <AlertDescription>
                    Esta organización se encuentra suspendida. Podés editar sus
                    datos o reactivarla si contás con permisos.
                  </AlertDescription>
                </Alert>
              )}

              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-text-primary text-lg font-semibold">
                    {organization.name}
                  </h3>
                  <Badge
                    variant={
                      organization.type === 'MSP' ? 'secondary' : 'neutral'
                    }
                  >
                    {organization.type}
                  </Badge>
                  <Badge
                    variant={
                      organization.status === 'ACTIVE' ? 'active' : 'warning'
                    }
                  >
                    {organization.status === 'ACTIVE' ? 'Activa' : 'Suspendida'}
                  </Badge>
                </div>
                <p className="text-text-secondary font-mono text-xs">
                  {organization.slug}
                </p>
              </div>

              <Separator />

              <dl className="grid grid-cols-1 gap-3 text-sm">
                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Identificador
                  </dt>
                  <dd className="text-text-primary mt-0.5 font-mono text-xs break-all">
                    {organization.id}
                  </dd>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    MSP asociada
                  </dt>
                  <dd className="text-text-primary mt-0.5 font-mono text-xs break-all">
                    {organization.mspId ?? '—'}
                  </dd>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Fecha de creación
                  </dt>
                  <dd className="text-text-primary mt-0.5">
                    {formatOrganizationDate(organization.createdAt)}
                  </dd>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Última actualización
                  </dt>
                  <dd className="text-text-primary mt-0.5">
                    {formatOrganizationDate(organization.updatedAt)}
                  </dd>
                </div>
              </dl>
            </>
          )}
        </div>

        {organization &&
          (canEdit || canSuspend || canReactivate || canDelete) && (
            <SheetFooter className="border-border border-t">
              <div className="flex flex-wrap gap-2">
                {canEdit && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onEdit(organization)}
                  >
                    <PencilIcon className="size-4" />
                    Editar
                  </Button>
                )}
                {canSuspend && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onSuspend(organization)}
                  >
                    <PauseCircleIcon className="size-4" />
                    Suspender
                  </Button>
                )}
                {canReactivate && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onReactivate(organization)}
                  >
                    <PlayCircleIcon className="size-4" />
                    Reactivar
                  </Button>
                )}
                {canDelete && (
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => onDelete(organization)}
                  >
                    <Trash2Icon className="size-4" />
                    Eliminar
                  </Button>
                )}
              </div>
            </SheetFooter>
          )}
      </SheetContent>
    </Sheet>
  );
}
