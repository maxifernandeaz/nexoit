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
import type { UserMemberResponse } from '@/api/generated';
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
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { getCurrentScopeKey, queryKeys } from '@/lib/query-keys';
import { formatRoleLabel } from '@/lib/role-labels';
import {
  buildPermissionContext,
  canManageUser,
  type PermissionContext,
} from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import { useUserMember } from '../hooks/use-users';
import { formatUserDate } from '../lib/user-formatters';

export interface UserDetailSheetProps {
  memberId: string | null;
  organization: TargetOrganizationContext | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEditMembership: (member: UserMemberResponse) => void;
  onDelete: (member: UserMemberResponse) => void;
}

export function UserDetailSheet({
  memberId,
  organization,
  open,
  onOpenChange,
  onEditMembership,
  onDelete,
}: UserDetailSheetProps) {
  const queryClient = useQueryClient();
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const detailQuery = useUserMember(
    open ? memberId : null,
    organization?.id ?? null,
  );

  useEffect(() => {
    if (!open || !detailQuery.isError) {
      return;
    }

    if (isApiError(detailQuery.error) && detailQuery.error.status === 404) {
      toast.error(detailQuery.error.message || 'Usuario no encontrado');
      void queryClient.invalidateQueries({
        queryKey: queryKeys.users.all(getCurrentScopeKey()),
      });
      onOpenChange(false);
    }
  }, [open, detailQuery.isError, detailQuery.error, queryClient, onOpenChange]);

  const member = detailQuery.data ?? null;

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

  const isSelf = member !== null && user !== null && member.id === user.id;

  const canEditMembership =
    member !== null && targetCtx
      ? canManageUser(targetCtx, member.membership.role, 'updateMembership')
      : false;
  const canDelete =
    member !== null && targetCtx
      ? canManageUser(targetCtx, member.membership.role, 'delete')
      : false;

  const isSuspended = organization?.status === 'SUSPENDED';

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Detalle de usuario</SheetTitle>
          <SheetDescription>
            Información del miembro y acciones disponibles según tus permisos.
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
                  <p>{formatApiErrorMessage(detailQuery.error)}</p>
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

          {member && (
            <>
              {!member.membership.isActive && (
                <Alert variant="warning">
                  <AlertTriangleIcon className="size-4" />
                  <AlertTitle>Membresía inactiva</AlertTitle>
                  <AlertDescription>
                    Esta membresía está inactiva. El usuario no opera en la
                    organización hasta reactivarla.
                  </AlertDescription>
                </Alert>
              )}

              {isSuspended && (
                <Alert variant="warning">
                  <AlertTriangleIcon className="size-4" />
                  <AlertTitle>Organización suspendida</AlertTitle>
                  <AlertDescription>
                    La organización objetivo está suspendida. La lectura está
                    disponible, pero las mutaciones están deshabilitadas.
                  </AlertDescription>
                </Alert>
              )}

              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-text-primary text-lg font-semibold">
                    {member.fullName}
                  </h3>
                  <Badge variant={member.userIsActive ? 'active' : 'danger'}>
                    {member.userIsActive ? 'Activo' : 'Inactivo'}
                  </Badge>
                </div>
                <p className="text-text-secondary text-sm break-all">
                  {member.email}
                </p>
              </div>

              <Separator />

              <dl className="grid grid-cols-1 gap-3 text-sm">
                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Rol
                  </dt>
                  <dd className="text-text-primary mt-0.5">
                    <Badge variant="secondary">
                      {formatRoleLabel(member.membership.role)}
                    </Badge>
                  </dd>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Estado de membresía
                  </dt>
                  <dd className="mt-0.5">
                    <Badge
                      variant={
                        member.membership.isActive ? 'active' : 'neutral'
                      }
                    >
                      {member.membership.isActive ? 'Activa' : 'Inactiva'}
                    </Badge>
                  </dd>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Membresía creada
                  </dt>
                  <dd className="text-text-primary mt-0.5">
                    {formatUserDate(member.membership.createdAt)}
                  </dd>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Membresía actualizada
                  </dt>
                  <dd className="text-text-primary mt-0.5">
                    {formatUserDate(member.membership.updatedAt)}
                  </dd>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Usuario creado
                  </dt>
                  <dd className="text-text-primary mt-0.5">
                    {formatUserDate(member.createdAt)}
                  </dd>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Usuario actualizado
                  </dt>
                  <dd className="text-text-primary mt-0.5">
                    {formatUserDate(member.updatedAt)}
                  </dd>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Identificador de usuario
                  </dt>
                  <dd className="text-text-primary mt-0.5 font-mono text-xs break-all">
                    {member.id}
                  </dd>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Identificador de membresía
                  </dt>
                  <dd className="text-text-primary mt-0.5 font-mono text-xs break-all">
                    {member.membership.id}
                  </dd>
                </div>

                <div>
                  <dt className="text-text-secondary text-xs font-medium">
                    Identificador de organización
                  </dt>
                  <dd className="text-text-primary mt-0.5 font-mono text-xs break-all">
                    {member.membership.organizationId}
                  </dd>
                </div>
              </dl>
            </>
          )}
        </div>

        {member && (canEditMembership || canDelete) && (
          <SheetFooter className="border-border border-t">
            <div className="flex flex-wrap gap-2">
              {canEditMembership && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isSelf}
                  title={
                    isSelf
                      ? 'No podés modificar tu propia membresía'
                      : undefined
                  }
                  onClick={() => onEditMembership(member)}
                >
                  <PencilIcon className="size-4" />
                  Editar membresía
                </Button>
              )}
              {canDelete && (
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={isSelf}
                  title={
                    isSelf
                      ? 'No podés modificar tu propia membresía'
                      : undefined
                  }
                  onClick={() => onDelete(member)}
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
