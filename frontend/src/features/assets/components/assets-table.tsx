import {
  AlertCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  LaptopIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Trash2Icon,
} from 'lucide-react';
import type { AssetListMeta, AssetResponse } from '@/api/generated';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import {
  buildPermissionContext,
  can,
  type PermissionContext,
} from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import type { AssetsTargetOrganization } from '../hooks/use-assets-target-organization';
import {
  assetStatusBadgeVariant,
  formatAssetCategory,
  formatAssetDate,
  formatAssetStatus,
} from '../lib/asset-formatters';

export interface AssetsTableProps {
  items: AssetResponse[];
  meta: AssetListMeta | undefined;
  page: number;
  hasActiveFilters: boolean;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  targetOrganization: AssetsTargetOrganization | null;
  onRetry: () => void;
  onPageChange: (nextPage: number) => void;
  onResetToFirstPage: () => void;
  onViewDetail: (asset: AssetResponse) => void;
  onEdit: (asset: AssetResponse) => void;
  onDelete: (asset: AssetResponse) => void;
}

export function AssetsTable({
  items,
  meta,
  page,
  hasActiveFilters,
  isLoading,
  isError,
  error,
  targetOrganization,
  onRetry,
  onPageChange,
  onResetToFirstPage,
  onViewDetail,
  onEdit,
  onDelete,
}: AssetsTableProps) {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  if (isLoading) {
    return (
      <div
        aria-label="Cargando activos"
        className="border-border bg-bg-surface space-y-3 rounded-lg border p-4 shadow-xs"
      >
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="flex items-center justify-between gap-4">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-8 w-8" />
          </div>
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <Alert variant="destructive">
        <AlertCircleIcon className="size-4" />
        <AlertTitle>No pudimos cargar el inventario</AlertTitle>
        <AlertDescription className="mt-2 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span>{formatApiErrorMessage(error)}</span>
          <Button variant="outline" size="sm" onClick={onRetry}>
            Reintentar
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  if (meta && meta.totalPages > 0 && page > meta.totalPages) {
    return (
      <div className="border-border bg-bg-surface flex flex-col items-center justify-center rounded-lg border px-6 py-12 text-center shadow-xs">
        <LaptopIcon
          aria-hidden="true"
          className="text-text-secondary mb-3 size-10 opacity-60"
        />
        <h2 className="text-text-primary text-base font-semibold">
          Página fuera de rango
        </h2>
        <p className="text-text-secondary mt-1 max-w-md text-sm">
          La página {page} supera el total disponible ({meta.totalPages}).
        </p>
        <Button variant="outline" className="mt-4" onClick={onResetToFirstPage}>
          Volver a la página 1
        </Button>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="border-border bg-bg-surface flex flex-col items-center justify-center rounded-lg border px-6 py-12 text-center shadow-xs">
        <LaptopIcon
          aria-hidden="true"
          className="text-text-secondary mb-3 size-10 opacity-60"
        />
        <h2 className="text-text-primary text-base font-semibold">
          {hasActiveFilters
            ? 'No encontramos activos con esos filtros'
            : 'Todavía no hay activos registrados'}
        </h2>
        <p className="text-text-secondary mt-1 max-w-md text-sm">
          {hasActiveFilters
            ? 'Probá ajustando el texto de búsqueda o los filtros aplicados.'
            : 'Cuando se registren activos en esta empresa cliente aparecerán listados aquí.'}
        </p>
      </div>
    );
  }

  const targetCtx: PermissionContext | null = targetOrganization
    ? buildPermissionContext(
        { status, user, activeOrganization },
        {
          id: targetOrganization.id,
          type: targetOrganization.type,
          status: targetOrganization.status,
        },
      )
    : null;

  const canEdit = targetCtx ? can(targetCtx, 'assets', 'edit') : false;
  const canDelete = targetCtx ? can(targetCtx, 'assets', 'delete') : false;

  return (
    <div className="space-y-4">
      <div className="border-border bg-bg-surface overflow-hidden rounded-lg border shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Activo</TableHead>
              <TableHead>Categoría</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Responsable</TableHead>
              <TableHead>Ubicación</TableHead>
              <TableHead>Creado</TableHead>
              <TableHead className="text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((asset) => (
              <TableRow key={asset.id}>
                <TableCell className="font-medium">
                  <div className="flex flex-col gap-0.5">
                    <button
                      type="button"
                      onClick={() => onViewDetail(asset)}
                      className="text-text-primary hover:text-primary focus-visible:outline-ring rounded-xs text-left font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      {asset.name}
                    </button>
                    {asset.assetTag && (
                      <span className="text-text-secondary font-mono text-xs">
                        {asset.assetTag}
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-text-secondary text-sm">
                  {formatAssetCategory(asset.category)}
                </TableCell>
                <TableCell>
                  <Badge variant={assetStatusBadgeVariant(asset.status)}>
                    {formatAssetStatus(asset.status)}
                  </Badge>
                </TableCell>
                <TableCell className="text-text-secondary text-sm">
                  {asset.assignedUser ? asset.assignedUser.fullName : '—'}
                </TableCell>
                <TableCell className="text-text-secondary text-sm">
                  {asset.location ?? '—'}
                </TableCell>
                <TableCell className="text-text-secondary text-sm">
                  {formatAssetDate(asset.createdAt)}
                </TableCell>
                <TableCell className="text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Acciones para ${asset.name}`}
                      >
                        <MoreHorizontalIcon className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => onViewDetail(asset)}>
                        <EyeIcon className="size-4" />
                        Ver detalle
                      </DropdownMenuItem>
                      {canEdit && (
                        <DropdownMenuItem onSelect={() => onEdit(asset)}>
                          <PencilIcon className="size-4" />
                          Editar
                        </DropdownMenuItem>
                      )}
                      {canDelete && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => onDelete(asset)}
                          >
                            <Trash2Icon className="size-4" />
                            Eliminar
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {meta && (
        <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
          <p className="text-text-secondary text-sm">
            Página {meta.page} de {Math.max(meta.totalPages, 1)} · {meta.total}{' '}
            {meta.total === 1 ? 'activo' : 'activos'}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={meta.page <= 1}
              onClick={() => onPageChange(meta.page - 1)}
            >
              <ChevronLeftIcon aria-hidden="true" className="size-4" />
              Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={meta.page >= meta.totalPages}
              onClick={() => onPageChange(meta.page + 1)}
            >
              Siguiente
              <ChevronRightIcon aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
