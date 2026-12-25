import { AlertCircleIcon, CopyIcon, FilterIcon } from 'lucide-react';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import type { AuditLogResponse } from '@/api/generated';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { useAuditLogDetail } from '../hooks/use-audit-logs';
import {
  auditActionBadgeVariant,
  formatAuditAction,
  formatAuditDateTime,
  formatAuditEntityType,
} from '../lib/audit-formatters';

export interface AuditLogDetailSheetProps {
  auditLogId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isMspAdmin: boolean;
  onFilterByActor: (actorUserId: string) => void;
  onFilterByEntity: (entityId: string) => void;
}

async function copyText(value: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copiado.`);
  } catch {
    toast.error(`No se pudo copiar ${label.toLowerCase()}.`);
  }
}

function isEmptyMetadata(metadata: AuditLogResponse['metadata']): boolean {
  if (metadata === null || metadata === undefined) {
    return true;
  }
  if (Array.isArray(metadata)) {
    return metadata.length === 0;
  }
  if (typeof metadata === 'object') {
    return Object.keys(metadata).length === 0;
  }
  return false;
}

function MetadataBlock({
  metadata,
}: {
  metadata: AuditLogResponse['metadata'];
}) {
  if (isEmptyMetadata(metadata)) {
    return <p className="text-text-secondary text-sm">Sin metadatos.</p>;
  }

  const pretty = JSON.stringify(metadata, null, 2);
  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void copyText(pretty, 'JSON de metadatos')}
        >
          <CopyIcon aria-hidden="true" className="size-4" />
          Copiar JSON
        </Button>
      </div>
      <pre className="border-border bg-bg-subtle text-text-primary max-h-80 overflow-auto rounded-md border p-3 font-mono text-xs whitespace-pre-wrap break-words">
        {pretty}
      </pre>
    </div>
  );
}

function DetailRow({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <p className="text-text-secondary text-xs font-medium">{label}</p>
      <div className="text-text-primary text-sm">{value}</div>
    </div>
  );
}

export function AuditLogDetailSheet({
  auditLogId,
  open,
  onOpenChange,
  isMspAdmin,
  onFilterByActor,
  onFilterByEntity,
}: AuditLogDetailSheetProps) {
  const detailQuery = useAuditLogDetail(open ? auditLogId : null);
  const item = detailQuery.data;
  const notFound =
    isApiError(detailQuery.error) && detailQuery.error.status === 404;

  const handleFilterActor = () => {
    if (!item?.actorUserId) {
      return;
    }
    onFilterByActor(item.actorUserId);
    onOpenChange(false);
  };

  const handleFilterEntity = () => {
    if (!item?.entityId) {
      return;
    }
    onFilterByEntity(item.entityId);
    onOpenChange(false);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>Detalle del registro de auditoría</SheetTitle>
          <SheetDescription>
            Información completa del evento, con visibilidad según tu rol.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-2 space-y-5 px-4 pb-6">
          {detailQuery.isLoading && (
            <div
              aria-label="Cargando detalle del registro"
              className="space-y-3"
            >
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          )}

          {detailQuery.isError && !notFound && (
            <Alert variant="destructive">
              <AlertCircleIcon className="size-4" />
              <AlertTitle>No pudimos cargar el registro</AlertTitle>
              <AlertDescription className="mt-2 flex items-center justify-between gap-3">
                <span>{formatApiErrorMessage(detailQuery.error)}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void detailQuery.refetch()}
                >
                  Reintentar
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {detailQuery.isError && notFound && (
            <Alert variant="destructive">
              <AlertCircleIcon className="size-4" />
              <AlertTitle>Registro no encontrado</AlertTitle>
              <AlertDescription>
                Registro de auditoría no encontrado o fuera de ámbito.
              </AlertDescription>
            </Alert>
          )}

          {item && !detailQuery.isError && (
            <>
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={auditActionBadgeVariant(item.action)}>
                    {formatAuditAction(item.action)}
                  </Badge>
                  <span className="text-text-secondary font-mono text-xs break-all">
                    {item.action}
                  </span>
                </div>
                <p className="text-text-primary text-sm">
                  {formatAuditDateTime(item.createdAt)}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-text-secondary text-xs">
                    ID del registro:
                  </span>
                  <code className="text-text-primary font-mono text-xs break-all">
                    {item.id}
                  </code>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void copyText(item.id, 'ID del registro')}
                  >
                    <CopyIcon aria-hidden="true" className="size-4" />
                    Copiar
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {item.actorUserId ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleFilterActor}
                    >
                      <FilterIcon aria-hidden="true" className="size-4" />
                      Filtrar por este actor
                    </Button>
                  ) : null}
                  {item.entityId ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleFilterEntity}
                    >
                      <FilterIcon aria-hidden="true" className="size-4" />
                      Filtrar por esta entidad
                    </Button>
                  ) : null}
                </div>
              </div>

              <Separator />

              <div className="space-y-3">
                <h3 className="text-text-primary text-sm font-semibold">
                  Actor
                </h3>
                {item.actor ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <DetailRow
                      label="Nombre"
                      value={
                        <span className="flex items-center gap-2">
                          <span>{item.actor.fullName}</span>
                          {item.actor.isDeleted ? (
                            <Badge variant="warning">Dado de baja</Badge>
                          ) : null}
                        </span>
                      }
                    />
                    <DetailRow
                      label="ID de usuario"
                      value={
                        <span className="font-mono text-xs break-all">
                          {item.actorUserId ?? '-'}
                        </span>
                      }
                    />
                    (no email shown; metadata is sanitized by backend)
                  </div>
                ) : (
                  <p className="text-text-secondary text-sm">
                    Sistema / Sin actor.
                  </p>
                )}
              </div>

              <Separator />

              <div className="space-y-3">
                <h3 className="text-text-primary text-sm font-semibold">
                  Organización
                </h3>
                {item.organization ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <DetailRow
                      label="Nombre"
                      value={
                        <span className="flex flex-wrap items-center gap-2">
                          <span>{item.organization.name}</span>
                          {item.organization.isDeleted ? (
                            <Badge variant="warning">Eliminada</Badge>
                          ) : null}
                        </span>
                      }
                    />
                    <DetailRow label="Slug" value={item.organization.slug} />
                    <DetailRow
                      label="Tipo"
                      value={
                        item.organization.type === 'MSP'
                          ? 'MSP'
                          : item.organization.type === 'CLIENT'
                            ? 'Cliente'
                            : '-'
                      }
                    />
                    <DetailRow
                      label="Estado"
                      value={
                        item.organization.status === 'ACTIVE'
                          ? 'Activa'
                          : item.organization.status === 'SUSPENDED'
                            ? 'Suspendida'
                            : '-'
                      }
                    />
                    <DetailRow
                      label="ID de organización"
                      value={
                        <span className="font-mono text-xs break-all">
                          {item.organization.id}
                        </span>
                      }
                    />
                  </div>
                ) : (
                  <p className="text-text-secondary text-sm">-</p>
                )}
              </div>

              <Separator />

              <div className="space-y-3">
                <h3 className="text-text-primary text-sm font-semibold">
                  Entidad afectada
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <DetailRow
                    label="Tipo"
                    value={formatAuditEntityType(item.entityType)}
                  />
                  <DetailRow
                    label="ID de entidad"
                    value={
                      item.entityId ? (
                        <span className="font-mono text-xs break-all">
                          {item.entityId}
                        </span>
                      ) : (
                        '-'
                      )
                    }
                  />
                </div>
              </div>

              {isMspAdmin ? (
                <>
                  <Separator />
                  <div className="space-y-3">
                    <h3 className="text-text-primary text-sm font-semibold">
                      Datos de red
                    </h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <DetailRow
                        label="Dirección IP"
                        value={
                          <span className="font-mono text-xs break-all">
                            {item.ipAddress ?? '-'}
                          </span>
                        }
                      />
                      <DetailRow
                        label="User-Agent"
                        value={
                          <span className="text-xs break-words">
                            {item.userAgent ?? '-'}
                          </span>
                        }
                      />
                    </div>
                  </div>
                </>
              ) : null}

              <Separator />

              <div className="space-y-3">
                <h3 className="text-text-primary text-sm font-semibold">
                  Metadatos del evento
                </h3>
                <MetadataBlock metadata={item.metadata} />
              </div>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
