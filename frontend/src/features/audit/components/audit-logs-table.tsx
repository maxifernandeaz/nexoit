import {
  AlertCircleIcon,
  CopyIcon,
  EyeIcon,
  FilterIcon,
  ScrollTextIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AuditLogListMeta, AuditLogResponse } from '@/api/generated';
import { DataTablePagination } from '@/components/shared/data-table-pagination';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
  auditActionBadgeVariant,
  formatAuditAction,
  formatAuditDateTime,
  formatAuditEntityType,
} from '../lib/audit-formatters';

export interface AuditLogsTableProps {
  items: AuditLogResponse[];
  meta: AuditLogListMeta | undefined;
  page: number;
  isMspSession: boolean;
  showIpColumn: boolean;
  hasActiveFilters: boolean;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  onPageChange: (nextPage: number) => void;
  onResetToFirstPage: () => void;
  onViewDetail: (item: AuditLogResponse) => void;
  onFilterByEntityId: (entityId: string) => void;
  onFilterByActorUserId: (actorUserId: string) => void;
}

function truncateId(value: string, max = 18): string {
  if (value.length <= max) {
    return value;
  }
  return `${value.slice(0, max)}…`;
}

async function copyToClipboard(value: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copiado.`);
  } catch {
    toast.error(`No se pudo copiar ${label.toLowerCase()}.`);
  }
}

export function AuditLogsTable({
  items,
  meta,
  page,
  isMspSession,
  showIpColumn,
  hasActiveFilters,
  isLoading,
  isError,
  error,
  onRetry,
  onPageChange,
  onResetToFirstPage,
  onViewDetail,
  onFilterByEntityId,
  onFilterByActorUserId,
}: AuditLogsTableProps) {
  if (isLoading) {
    return (
      <div
        aria-label="Cargando registros de auditoría"
        className="border-border bg-bg-surface space-y-3 rounded-lg border p-4 shadow-xs"
      >
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="flex items-center justify-between gap-4">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-5 w-32" />
            {isMspSession && <Skeleton className="h-5 w-32" />}
            {showIpColumn && <Skeleton className="h-5 w-24" />}
            <Skeleton className="h-8 w-20" />
          </div>
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <Alert variant="destructive">
        <AlertCircleIcon className="size-4" />
        <AlertTitle>No pudimos cargar los registros de auditoría</AlertTitle>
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
        <ScrollTextIcon
          aria-hidden="true"
          className="text-text-secondary mb-3 size-10"
        />
        <h2 className="text-text-primary text-base font-semibold">
          Página fuera de rango
        </h2>
        <p className="text-text-secondary mt-1 max-w-md text-sm">
          La página {page} no tiene resultados. Hay {meta.totalPages}{' '}
          {meta.totalPages === 1 ? 'página disponible' : 'páginas disponibles'}.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-4"
          onClick={onResetToFirstPage}
        >
          Volver a la página 1
        </Button>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="border-border bg-bg-surface flex flex-col items-center justify-center rounded-lg border px-6 py-12 text-center shadow-xs">
        <ScrollTextIcon
          aria-hidden="true"
          className="text-text-secondary mb-3 size-10"
        />
        <h2 className="text-text-primary text-base font-semibold">
          {hasActiveFilters
            ? 'No encontramos registros con esos filtros'
            : 'Todavía no hay registros de auditoría'}
        </h2>
        <p className="text-text-secondary mt-1 max-w-md text-sm">
          {hasActiveFilters
            ? 'Probá ajustando los filtros o ampliando el rango de fechas.'
            : 'Cuando se registren eventos de seguridad y operación aparecerán listados aquí.'}
        </p>
      </div>
    );
  }

  const total = meta?.total ?? items.length;
  const totalPages = meta?.totalPages ?? 1;

  return (
    <div className="border-border bg-bg-surface overflow-hidden rounded-lg border shadow-xs">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fecha y hora</TableHead>
              <TableHead>Acción</TableHead>
              <TableHead>Entidad</TableHead>
              <TableHead>Actor</TableHead>
              {isMspSession && <TableHead>Organización</TableHead>}
              {showIpColumn && <TableHead>IP</TableHead>}
              <TableHead className="text-right">Detalle</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <TableRow key={item.id}>
                <TableCell className="text-text-primary text-sm whitespace-nowrap">
                  {formatAuditDateTime(item.createdAt)}
                </TableCell>

                <TableCell className="min-w-56">
                  <div className="flex flex-col items-start gap-1">
                    <Badge variant={auditActionBadgeVariant(item.action)}>
                      {formatAuditAction(item.action)}
                    </Badge>
                    <span className="text-text-secondary font-mono text-[11px]">
                      {item.action}
                    </span>
                  </div>
                </TableCell>

                <TableCell className="min-w-52">
                  <div className="flex flex-col gap-1">
                    <span className="text-text-primary text-sm">
                      {formatAuditEntityType(item.entityType)}
                    </span>
                    {item.entityId ? (
                      <div className="flex items-center gap-1">
                        <span
                          className="text-text-secondary font-mono text-xs"
                          title={item.entityId}
                        >
                          {truncateId(item.entityId)}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          aria-label={`Copiar ID de entidad ${item.entityId}`}
                          onClick={() =>
                            void copyToClipboard(
                              item.entityId ?? '',
                              'ID de entidad',
                            )
                          }
                        >
                          <CopyIcon aria-hidden="true" className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          aria-label={`Filtrar por entidad ${item.entityId}`}
                          title="Filtrar por esta entidad"
                          onClick={() =>
                            onFilterByEntityId(item.entityId ?? '')
                          }
                        >
                          <FilterIcon aria-hidden="true" className="size-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <span className="text-text-secondary text-xs">-</span>
                    )}
                  </div>
                </TableCell>

                <TableCell className="min-w-44">
                  {item.actor ? (
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <span className="text-text-primary text-sm">
                          {item.actor.fullName}
                        </span>
                        {item.actor.isDeleted ? (
                          <Badge variant="warning">Eliminado</Badge>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onFilterByActorUserId(item.actorUserId ?? '')
                        }
                        className="text-primary w-fit text-xs hover:underline"
                        title="Filtrar por este actor"
                      >
                        Filtrar por actor
                      </button>
                    </div>
                  ) : (
                    <span className="text-text-secondary text-sm">
                      Sistema / Sin actor
                    </span>
                  )}
                </TableCell>

                {isMspSession && (
                  <TableCell className="min-w-44">
                    {item.organization ? (
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-text-primary text-sm">
                            {item.organization.name}
                          </span>
                          {item.organization.isDeleted ? (
                            <Badge variant="warning">Eliminada</Badge>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.organization.type ? (
                            <Badge variant="neutral">
                              {item.organization.type === 'MSP'
                                ? 'MSP'
                                : 'Cliente'}
                            </Badge>
                          ) : null}
                          {item.organization.status ? (
                            <Badge
                              variant={
                                item.organization.status === 'ACTIVE'
                                  ? 'active'
                                  : 'warning'
                              }
                            >
                              {item.organization.status === 'ACTIVE'
                                ? 'Activa'
                                : 'Suspendida'}
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                    ) : (
                      <span className="text-text-secondary text-sm">-</span>
                    )}
                  </TableCell>
                )}

                {showIpColumn && (
                  <TableCell className="text-text-secondary font-mono text-xs whitespace-nowrap">
                    {item.ipAddress ?? '-'}
                  </TableCell>
                )}

                <TableCell className="text-right">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onViewDetail(item)}
                  >
                    <EyeIcon aria-hidden="true" className="size-4" />
                    Ver detalle
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <DataTablePagination
        page={meta?.page ?? page}
        totalPages={totalPages}
        total={total}
        singularLabel="registro"
        pluralLabel="registros"
        onPageChange={onPageChange}
      />
    </div>
  );
}
