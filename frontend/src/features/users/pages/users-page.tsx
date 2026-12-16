import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AlertCircleIcon, AlertTriangleIcon } from 'lucide-react';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import type { MembershipRole, UserMemberResponse } from '@/api/generated';
import { PageHeader } from '@/components/shared/page-header';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useTargetOrganizationResolution,
  type TargetOrganizationContext,
} from '@/features/organizations/hooks/use-target-organizations';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { getOrganizationRoleOptions } from '@/lib/role-options';
import {
  buildPermissionContext,
  can,
  type PermissionContext,
} from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import { USERS_PAGE_SIZE, type MembershipStatusFilter } from '../api/users-api';
import { UserDeleteDialog } from '../components/user-delete-dialog';
import { UserDetailSheet } from '../components/user-detail-sheet';
import { UserMembershipDialog } from '../components/user-membership-dialog';
import { UsersTable } from '../components/users-table';
import { UsersToolbar } from '../components/users-toolbar';
import { useUsersList } from '../hooks/use-users';
import { ORGANIZATION_ROLES } from '../schemas/membership-schema';

function parsePageParam(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw)) {
    return 1;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
}

function parseSearchParam(raw: string | null): string {
  return raw ? raw.trim() : '';
}

function parseRoleParam(raw: string | null): MembershipRole | 'ALL' {
  if (!raw) {
    return 'ALL';
  }
  return ORGANIZATION_ROLES.find((role) => role === raw) ?? 'ALL';
}

function parseMembershipStatusParam(
  raw: string | null,
): MembershipStatusFilter {
  if (raw === 'ACTIVE' || raw === 'INACTIVE') {
    return raw;
  }
  return 'ALL';
}

export function UsersPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const authStatus = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const rawOrganizationId = searchParams.get('organizationId');
  const page = parsePageParam(searchParams.get('page'));
  const search = parseSearchParam(searchParams.get('search'));
  const rawRole = parseRoleParam(searchParams.get('role'));
  const membershipStatus = parseMembershipStatusParam(
    searchParams.get('membershipStatus'),
  );

  const [detailMemberId, setDetailMemberId] = useState<string | null>(null);
  const [membershipMember, setMembershipMember] =
    useState<UserMemberResponse | null>(null);
  const [deleteMember, setDeleteMember] = useState<UserMemberResponse | null>(
    null,
  );

  const sessionCtx = useMemo(
    () =>
      buildPermissionContext({
        status: authStatus,
        user,
        activeOrganization,
      }),
    [authStatus, user, activeOrganization],
  );

  const resolution = useTargetOrganizationResolution(rawOrganizationId);
  const targetOrganization = resolution.organization;

  const actor = useMemo(
    () => ({
      platformRole: user?.platformRole ?? null,
      role: activeOrganization?.role ?? null,
    }),
    [user, activeOrganization],
  );

  const roleOptions = useMemo(
    () =>
      targetOrganization
        ? getOrganizationRoleOptions(actor, targetOrganization.type)
        : [],
    [actor, targetOrganization],
  );

  const roleFilter: MembershipRole | 'ALL' =
    rawRole !== 'ALL' && roleOptions.includes(rawRole) ? rawRole : 'ALL';

  const targetCtx: PermissionContext = useMemo(
    () =>
      buildPermissionContext(
        { status: authStatus, user, activeOrganization },
        targetOrganization
          ? {
              id: targetOrganization.id,
              type: targetOrganization.type,
              status: targetOrganization.status,
            }
          : null,
      ),
    [authStatus, user, activeOrganization, targetOrganization],
  );

  const canSelectOrganization =
    sessionCtx.scope === 'MSP' && sessionCtx.role === 'MSP_ADMIN';
  const showRoleFilter = canSelectOrganization;
  const canCreateInvitation = can(targetCtx, 'invitations', 'create');
  const isSuspended = targetOrganization?.status === 'SUSPENDED';

  const notifiedFallbackRef = useRef<string | null>(null);

  useEffect(() => {
    const resolvedId = targetOrganization?.id;
    if (!resolvedId || resolvedId === rawOrganizationId) {
      return;
    }

    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('organizationId', resolvedId);
      next.delete('page');
      next.delete('role');
      return next;
    });
  }, [targetOrganization?.id, rawOrganizationId, setSearchParams]);

  useEffect(() => {
    const fallbackError = resolution.fallbackError;
    if (!isApiError(fallbackError)) {
      return;
    }
    if (fallbackError.status !== 404 && fallbackError.status !== 403) {
      return;
    }

    const key = `${fallbackError.status}:${fallbackError.message}`;
    if (notifiedFallbackRef.current === key) {
      return;
    }

    notifiedFallbackRef.current = key;
    toast.error(fallbackError.message || 'Organización no encontrada');
  }, [resolution.fallbackError]);

  const listQuery = useUsersList({
    organizationId: targetOrganization?.id ?? null,
    page,
    limit: USERS_PAGE_SIZE,
    ...(roleFilter !== 'ALL' ? { role: roleFilter } : {}),
    ...(membershipStatus !== 'ALL'
      ? { isActive: membershipStatus === 'ACTIVE' }
      : {}),
    ...(search ? { search } : {}),
  });

  const handleOrganizationSelect = useCallback(
    (organization: TargetOrganizationContext) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('organizationId', organization.id);
        next.delete('page');
        next.delete('role');
        return next;
      });
    },
    [setSearchParams],
  );

  const handleSearchChange = useCallback(
    (nextSearch: string) => {
      const normalized = nextSearch.trim();
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (normalized) {
          next.set('search', normalized);
        } else {
          next.delete('search');
        }
        next.delete('page');
        return next;
      });
    },
    [setSearchParams],
  );

  const handleRoleChange = useCallback(
    (nextRole: MembershipRole | 'ALL') => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (nextRole === 'ALL') {
          next.delete('role');
        } else {
          next.set('role', nextRole);
        }
        next.delete('page');
        return next;
      });
    },
    [setSearchParams],
  );

  const handleMembershipStatusChange = useCallback(
    (nextStatus: MembershipStatusFilter) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (nextStatus === 'ALL') {
          next.delete('membershipStatus');
        } else {
          next.set('membershipStatus', nextStatus);
        }
        next.delete('page');
        return next;
      });
    },
    [setSearchParams],
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      const safePage = nextPage >= 1 ? Math.floor(nextPage) : 1;
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (safePage <= 1) {
          next.delete('page');
        } else {
          next.set('page', String(safePage));
        }
        return next;
      });
    },
    [setSearchParams],
  );

  const handleResetToFirstPage = useCallback(() => {
    handlePageChange(1);
  }, [handlePageChange]);

  const hasActiveFilters =
    Boolean(search) || roleFilter !== 'ALL' || membershipStatus !== 'ALL';

  const handleResetFilters = useCallback(() => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('search');
      next.delete('role');
      next.delete('membershipStatus');
      next.delete('page');
      return next;
    });
  }, [setSearchParams]);

  return (
    <section className="space-y-6">
      <PageHeader
        title="Usuarios"
        description="Administrá los miembros de la organización objetivo y sus roles."
      />

      {resolution.isError ? (
        <Alert variant="destructive">
          <AlertCircleIcon className="size-4" />
          <AlertTitle>No pudimos resolver la organización objetivo</AlertTitle>
          <AlertDescription className="mt-2 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>{formatApiErrorMessage(resolution.error)}</span>
            <Button variant="outline" size="sm" onClick={resolution.retry}>
              Reintentar
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <UsersToolbar
            organization={targetOrganization}
            canSelectOrganization={canSelectOrganization}
            isResolvingOrganization={resolution.isLoading}
            onOrganizationSelect={handleOrganizationSelect}
            search={search}
            onSearchChange={handleSearchChange}
            role={roleFilter}
            roleOptions={roleOptions}
            showRoleFilter={showRoleFilter}
            onRoleChange={handleRoleChange}
            membershipStatus={membershipStatus}
            onMembershipStatusChange={handleMembershipStatusChange}
            canCreateInvitation={canCreateInvitation}
            hasActiveFilters={hasActiveFilters}
            onResetFilters={handleResetFilters}
          />

          {isSuspended && (
            <Alert variant="warning">
              <AlertTriangleIcon className="size-4" aria-hidden="true" />
              <AlertTitle>Organización suspendida</AlertTitle>
              <AlertDescription>
                La organización objetivo está suspendida. Podés consultar los
                usuarios, pero las acciones de edición y baja están
                deshabilitadas.
              </AlertDescription>
            </Alert>
          )}

          {targetOrganization ? (
            <UsersTable
              items={listQuery.data?.items ?? []}
              meta={listQuery.data?.meta}
              page={page}
              hasActiveFilters={hasActiveFilters}
              isLoading={listQuery.isLoading}
              isError={listQuery.isError}
              error={listQuery.error}
              targetOrganization={targetOrganization}
              onRetry={() => void listQuery.refetch()}
              onPageChange={handlePageChange}
              onResetToFirstPage={handleResetToFirstPage}
              onViewDetail={(member) => setDetailMemberId(member.id)}
              onEditMembership={(member) => setMembershipMember(member)}
              onDelete={(member) => setDeleteMember(member)}
            />
          ) : resolution.isLoading ? (
            <div
              aria-label="Cargando usuarios"
              className="border-border bg-bg-surface space-y-3 rounded-lg border p-4 shadow-xs"
            >
              {Array.from({ length: 4 }).map((_, index) => (
                <div
                  key={index}
                  className="flex items-center justify-between gap-4"
                >
                  <Skeleton className="h-5 w-48" />
                  <Skeleton className="h-5 w-40" />
                  <Skeleton className="h-5 w-24" />
                  <Skeleton className="h-8 w-8" />
                </div>
              ))}
            </div>
          ) : (
            <div className="border-border bg-bg-surface flex flex-col items-center justify-center rounded-lg border px-6 py-12 text-center shadow-xs">
              <h2 className="text-text-primary text-base font-semibold">
                No hay una organización objetivo disponible
              </h2>
              <p className="text-text-secondary mt-1 max-w-md text-sm">
                Seleccioná o resolvé una organización para administrar sus
                usuarios.
              </p>
            </div>
          )}
        </>
      )}

      {targetOrganization && (
        <>
          <UserMembershipDialog
            open={membershipMember !== null}
            onOpenChange={(open) => {
              if (!open) {
                setMembershipMember(null);
              }
            }}
            member={membershipMember}
            organization={targetOrganization}
            roleOptions={roleOptions}
          />

          <UserDetailSheet
            memberId={detailMemberId}
            organization={targetOrganization}
            open={detailMemberId !== null}
            onOpenChange={(open) => {
              if (!open) {
                setDetailMemberId(null);
              }
            }}
            onEditMembership={(member) => setMembershipMember(member)}
            onDelete={(member) => setDeleteMember(member)}
          />

          <UserDeleteDialog
            open={deleteMember !== null}
            onOpenChange={(open) => {
              if (!open) {
                setDeleteMember(null);
              }
            }}
            member={deleteMember}
            organization={targetOrganization}
            onDeleted={(memberId) => {
              setDeleteMember(null);
              if (detailMemberId === memberId) {
                setDetailMemberId(null);
              }
            }}
          />
        </>
      )}
    </section>
  );
}
