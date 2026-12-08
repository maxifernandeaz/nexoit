import {
  AlertCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  MailIcon,
  MoreHorizontalIcon,
  Trash2Icon,
} from 'lucide-react';
import type {
  InvitationListMeta,
  InvitationResponse,
} from '@/api/generated';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { formatRoleLabel } from '@/lib/role-labels';
import {
  buildPermissionContext,
  can,
  canRevokeInvitation,
} from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import { formatUserDate } from '@/features/users/lib/user-formatters';

export interface InvitationsTableProps {
  items: InvitationResponse[];
  meta: InvitationListMeta | undefined;
  page: number;
  hasActiveFilters: boolean;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  targetOrganization: TargetOrganizationContext | null;
  onRetry: () => void;
  onPageChange: (nextPage: number) => void;
  onResetToFirstPage: () => void;
  onRevoke: (invitation: InvitationResponse) => void;
}

function statusBadgeVariant(status: InvitationResponse['status']): 'active' | 'neutral' | 'warning' | 'danger' {
  if (status === 'PENDING') return 'warning';
  if (status === 'ACCEPTED') return 'active';
  if (status === 'REVOKED') return 'neutral';
  return 'danger';
}

function statusLabel(status: InvitationResponse['status']): string {
  if (status === 'PENDING') return 'Pendiente';
  if (status === 'ACCEPTED') return 'Aceptada';
  if (status === 'REVOKED') return 'Revocada';
  return 'Expirada';
}

export function InvitationsTable({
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
  onRevoke,
}: InvitationsTableProps) {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  if (isLoading) {
    return (
      <div
        aria-label="Cargando invitaciones"
        className="border-border bg-bg-surface space-y-3 rounded-lg border p-4 shadow-xs"
      >
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="flex items-center justify-between gap-4">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-5 w-24" />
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
        <AlertTitle>No pudimos cargar las invitaciones</AlertTitle>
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
        <MailIcon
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
        <MailIcon
          aria-hidden="true"
          className="text-text-secondary mb-3 size-10 opacity-60"
        />
        <h2 className="text-text-primary text-base font-semibold">
          {hasActiveFilters
            ? 'No encontramos invitaciones con esos filtros'
            : 'Todavía no hay invitaciones para esta organización'}
        </h2>
        <p className="text-text-secondary mt-1 max-w-md text-sm">
          {hasActiveFilters
            ? 'Probá ajustando el filtro de estado.'
            : 'Cuando se creen invitaciones aparecerán listadas aquí.'}
        </p>
      </div>
    );
  }

  const targetCtx = targetOrganization
    ? buildPermissionContext(
        { status, user, activeOrganization },
        {
          id: targetOrganization.id,
          type: targetOrganization.type,
          status: targetOrganization.status,
        },
      )
    : null;

  return (
    <div className="space-y-4">
      <div className="border-border bg-bg-surface overflow-hidden rounded-lg border shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Email</TableHead>
              <TableHead>Rol</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Expira</TableHead>
              <TableHead>Creada</TableHead>
              <TableHead>Invitado por</TableHead>
              <TableHead className="text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((invitation) => {
              const canRevoke =
                invitation.status === 'PENDING' &&
                targetCtx !== null &&
                can(targetCtx, 'invitations', 'revoke') &&
                canRevokeInvitation(targetCtx, invitation.role);

              return (
                <TableRow key={invitation.id}>
                  <TableCell className="font-medium">{invitation.email}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">
                      {formatRoleLabel(invitation.role)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={statusBadgeVariant(invitation.status)}>
                      {statusLabel(invitation.status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-text-secondary text-sm">
                    {formatUserDate(invitation.expiresAt)}
                  </TableCell>
                  <TableCell className="text-text-secondary text-sm">
                    {formatUserDate(invitation.createdAt)}
                  </TableCell>
                  <TableCell className="text-text-secondary font-mono text-xs">
                    {invitation.invitedById
                      ? `${invitation.invitedById.slice(0, 8)}…`
                      : '—'}
                  </TableCell>
                  <TableCell className="text-right">
                    {canRevoke ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Acciones para ${invitation.email}`}
                          >
                            <MoreHorizontalIcon className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => onRevoke(invitation)}
                          >
                            <Trash2Icon className="size-4" />
                            Revocar
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : (
                      <span className="text-text-secondary text-xs">—</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {meta && (
        <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
          <p className="text-text-secondary text-sm">
            Página {meta.page} de {Math.max(meta.totalPages, 1)} · {meta.total}{' '}
            {meta.total === 1 ? 'invitación' : 'invitaciones'}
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
