import {
  AlertCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Trash2Icon,
  UsersIcon,
} from 'lucide-react';
import type { UserListMeta, UserMemberResponse } from '@/api/generated';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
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
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { formatRoleLabel } from '@/lib/role-labels';
import {
  buildPermissionContext,
  canManageUser,
  type PermissionContext,
} from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import { formatUserDate } from '../lib/user-formatters';

export interface UsersTableProps {
  items: UserMemberResponse[];
  meta: UserListMeta | undefined;
  page: number;
  hasActiveFilters: boolean;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  targetOrganization: TargetOrganizationContext | null;
  onRetry: () => void;
  onPageChange: (nextPage: number) => void;
  onResetToFirstPage: () => void;
  onViewDetail: (member: UserMemberResponse) => void;
  onEditMembership: (member: UserMemberResponse) => void;
  onDelete: (member: UserMemberResponse) => void;
}

export function UsersTable({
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
  onEditMembership,
  onDelete,
}: UsersTableProps) {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  if (isLoading) {
    return (
      <div
        aria-label="Cargando usuarios"
        className="border-border bg-bg-surface space-y-3 rounded-lg border p-4 shadow-xs"
      >
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="flex items-center justify-between gap-4">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-5 w-20" />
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
        <AlertTitle>No pudimos cargar los usuarios</AlertTitle>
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
        <UsersIcon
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
        <UsersIcon
          aria-hidden="true"
          className="text-text-secondary mb-3 size-10 opacity-60"
        />
        <h2 className="text-text-primary text-base font-semibold">
          {hasActiveFilters
            ? 'No encontramos usuarios con esos filtros'
            : 'Todavía no hay usuarios en esta organización'}
        </h2>
        <p className="text-text-secondary mt-1 max-w-md text-sm">
          {hasActiveFilters
            ? 'Probá ajustando el texto de búsqueda o los filtros aplicados.'
            : 'Cuando se incorporen usuarios aparecerán listados aquí.'}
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

  const currentUserId = user?.id ?? null;

  return (
    <div className="space-y-4">
      <div className="border-border bg-bg-surface overflow-hidden rounded-lg border shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nombre</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Rol</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Usuario</TableHead>
              <TableHead>Creado</TableHead>
              <TableHead className="text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((member) => {
              const isSelf =
                currentUserId !== null && member.id === currentUserId;
              const canEditMembership = targetCtx
                ? canManageUser(
                    targetCtx,
                    member.membership.role,
                    'updateMembership',
                  )
                : false;
              const canDelete = targetCtx
                ? canManageUser(targetCtx, member.membership.role, 'delete')
                : false;
              const canManageAny = canEditMembership || canDelete;

              return (
                <TableRow key={member.id}>
                  <TableCell className="font-medium">
                    <button
                      type="button"
                      onClick={() => onViewDetail(member)}
                      className="text-text-primary hover:text-primary focus-visible:outline-ring rounded-xs text-left font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      {member.fullName}
                    </button>
                    {isSelf && (
                      <Badge variant="outline" className="ml-2">
                        Vos
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-text-secondary text-sm">
                    {member.email}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">
                      {formatRoleLabel(member.membership.role)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        member.membership.isActive ? 'active' : 'neutral'
                      }
                    >
                      {member.membership.isActive ? 'Activa' : 'Inactiva'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={member.userIsActive ? 'active' : 'danger'}>
                      {member.userIsActive ? 'Activo' : 'Inactivo'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-text-secondary text-sm">
                    {formatUserDate(member.createdAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Acciones para ${member.fullName}`}
                        >
                          <MoreHorizontalIcon className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => onViewDetail(member)}>
                          <EyeIcon className="size-4" />
                          Ver detalle
                        </DropdownMenuItem>
                        {canEditMembership && (
                          <DropdownMenuItem
                            disabled={isSelf}
                            title={
                              isSelf
                                ? 'No podés modificar tu propia membresía'
                                : undefined
                            }
                            onSelect={() => onEditMembership(member)}
                          >
                            <PencilIcon className="size-4" />
                            Editar membresía
                          </DropdownMenuItem>
                        )}
                        {canDelete && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              disabled={isSelf}
                              title={
                                isSelf
                                  ? 'No podés modificar tu propia membresía'
                                  : undefined
                              }
                              onSelect={() => onDelete(member)}
                            >
                              <Trash2Icon className="size-4" />
                              Eliminar
                            </DropdownMenuItem>
                          </>
                        )}
                        {isSelf && canManageAny && (
                          <DropdownMenuLabel className="text-text-secondary text-xs font-normal">
                            No podés modificar tu propia membresía
                          </DropdownMenuLabel>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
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
            {meta.total === 1 ? 'usuario' : 'usuarios'}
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
