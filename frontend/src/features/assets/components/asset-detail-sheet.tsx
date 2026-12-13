import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  PencilIcon,
  Trash2Icon,
} from 'lucide-react';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import type { AssetResponse } from '@/api/generated';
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
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { getCurrentScopeKey, queryKeys } from '@/lib/query-keys';
import {
  buildPermissionContext,
  can,
  type PermissionContext,
} from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import { useAssetDetail } from '../hooks/use-assets';
import type { AssetsTargetOrganization } from '../hooks/use-assets-target-organization';
import {
  assetStatusBadgeVariant,
  formatAssetCategory,
  formatAssetDate,
  formatAssetStatus,
} from '../lib/asset-formatters';
import {
  parseAssetSpecifications,
  type AssetSpecificationValue,
} from '../schemas/asset-specifications';

export interface AssetDetailSheetProps {
  assetId: string | null;
  organization: AssetsTargetOrganization | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (asset: AssetResponse) => void;
  onDelete: (asset: AssetResponse) => void;
}

function formatSpecificationValue(value: AssetSpecificationValue): string {
  if (typeof value === 'boolean') {
    return value ? 'Sí' : 'No';
  }
  if (value === null) {
    return '—';
  }
  return String(value);
}

export function AssetDetailSheet({
  assetId,
  organization,
  open,
  onOpenChange,
  onEdit,
  onDelete,
}: AssetDetailSheetProps) {
  const queryClient = useQueryClient();
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const detailQuery = useAssetDetail(open ? assetId : null);

  useEffect(() => {
    if (!open || !detailQuery.isError) {
      return;
    }

    if (isApiError(detailQuery.error) && detailQuery.error.status === 404) {
      toast.error(detailQuery.error.message || 'Activo no encontrado');
      void queryClient.invalidateQueries({
        queryKey: queryKeys.assets.all(getCurrentScopeKey()),
      });
      onOpenChange(false);
    }
  }, [open, detailQuery.isError, detailQuery.error, queryClient, onOpenChange]);

  const asset = detailQuery.data ?? null;

  const targetCtx: PermissionContext | null = organization
    ? buildPermissionContext(
        { status, user, activeOrganization },
        {
          id: organization.id,
          type: organization.type,
          status: organization.status,
        },
      )
    : null;

  const canEdit =
    asset !== null && targetCtx ? can(targetCtx, 'assets', 'edit') : false;
  const canDelete =
    asset !== null && targetCtx ? can(targetCtx, 'assets', 'delete') : false;

  const isSuspended = organization?.status === 'SUSPENDED';
  const specifications = asset
    ? parseAssetSpecifications(asset.specifications)
    : null;
  const specificationEntries = specifications
    ? Object.entries(specifications)
    : [];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Detalle de activo</SheetTitle>
          <SheetDescription>
            Información técnica, asignación y estado del activo seleccionado.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-4">
          {detailQuery.isLoading && (
            <div className="space-y-3" aria-label="Cargando detalle">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-24 w-full" />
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
                  <p>{formatApiErrorMessage(detailQuery.error)}</p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void detailQuery.refetch()}
                  >
                    Reintentar
                  </Button>
                </AlertDescription>
              </Alert>
            )}

          {asset && (
            <>
              {asset.status === 'RETIRED' && (
                <Alert variant="warning">
                  <AlertTriangleIcon className="size-4" />
                  <AlertTitle>Activo retirado</AlertTitle>
                  <AlertDescription>
                    Este activo figura como retirado. Su estado es terminal y no
                    puede reactivarse ni recibir un responsable.
                  </AlertDescription>
                </Alert>
              )}

              {isSuspended && (
                <Alert variant="warning">
                  <AlertTriangleIcon className="size-4" />
                  <AlertTitle>Organización suspendida</AlertTitle>
                  <AlertDescription>
                    La empresa cliente objetivo está suspendida. La lectura está
                    disponible, pero las mutaciones están deshabilitadas.
                  </AlertDescription>
                </Alert>
              )}

              <div className="space-y-2">
                <h3 className="text-text-primary text-lg font-semibold">
                  {asset.name}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  {asset.assetTag && (
                    <Badge variant="outline" className="font-mono">
                      {asset.assetTag}
                    </Badge>
                  )}
                  <Badge variant="secondary">
                    {formatAssetCategory(asset.category)}
                  </Badge>
                  <Badge variant={assetStatusBadgeVariant(asset.status)}>
                    {formatAssetStatus(asset.status)}
                  </Badge>
                </div>
              </div>

              <Separator />

              <dl className="grid grid-cols-1 gap-3 text-sm">
                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Responsable
                  </dt>
                  <dd className="text-text-primary mt-0.5">
                    {asset.assignedUser ? (
                      <div className="flex flex-col">
                        <span className="font-medium">
                          {asset.assignedUser.fullName}
                        </span>
                        <span className="text-text-secondary text-xs">
                          {asset.assignedUser.email}
                        </span>
                      </div>
                    ) : (
                      <span className="text-text-secondary">
                        Sin responsable asignado
                      </span>
                    )}
                  </dd>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-text-secondary text-xs font-medium">
                      Marca
                    </dt>
                    <dd className="text-text-primary mt-0.5">
                      {asset.brand ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-secondary text-xs font-medium">
                      Modelo
                    </dt>
                    <dd className="text-text-primary mt-0.5">
                      {asset.model ?? '—'}
                    </dd>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-text-secondary text-xs font-medium">
                      Número de serie
                    </dt>
                    <dd className="text-text-primary mt-0.5 font-mono text-xs break-all">
                      {asset.serialNumber ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-secondary text-xs font-medium">
                      Ubicación
                    </dt>
                    <dd className="text-text-primary mt-0.5">
                      {asset.location ?? '—'}
                    </dd>
                  </div>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Notas
                  </dt>
                  <dd className="text-text-primary mt-0.5 whitespace-pre-wrap">
                    {asset.notes ?? '—'}
                  </dd>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Especificaciones técnicas
                  </dt>
                  <dd className="mt-1">
                    {specificationEntries.length === 0 ? (
                      <span className="text-text-secondary">
                        Sin especificaciones registradas
                      </span>
                    ) : (
                      <div className="border-border divide-border divide-y rounded-md border">
                        {specificationEntries.map(([key, value]) => (
                          <div
                            key={key}
                            className="flex items-center justify-between gap-3 px-3 py-1.5 text-xs"
                          >
                            <span className="text-text-secondary font-mono">
                              {key}
                            </span>
                            <span className="text-text-primary font-medium break-all">
                              {formatSpecificationValue(value)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </dd>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-text-secondary text-xs font-medium">
                      Creado
                    </dt>
                    <dd className="text-text-primary mt-0.5">
                      {formatAssetDate(asset.createdAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-secondary text-xs font-medium">
                      Actualizado
                    </dt>
                    <dd className="text-text-primary mt-0.5">
                      {formatAssetDate(asset.updatedAt)}
                    </dd>
                  </div>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Identificador del activo
                  </dt>
                  <dd className="text-text-primary mt-0.5 font-mono text-xs break-all">
                    {asset.id}
                  </dd>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Identificador de organización
                  </dt>
                  <dd className="text-text-primary mt-0.5 font-mono text-xs break-all">
                    {asset.organizationId}
                  </dd>
                </div>
              </dl>
            </>
          )}
        </div>

        {asset && (canEdit || canDelete) && (
          <SheetFooter className="border-border border-t">
            <div className="flex flex-wrap gap-2">
              {canEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onEdit(asset)}
                >
                  <PencilIcon className="size-4" />
                  Editar
                </Button>
              )}
              {canDelete && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => onDelete(asset)}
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
