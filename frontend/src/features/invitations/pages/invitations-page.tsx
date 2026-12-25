import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AlertCircleIcon, AlertTriangleIcon } from 'lucide-react';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import type { InvitationResponse, MembershipRole } from '@/api/generated';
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
import {
  INVITATIONS_PAGE_SIZE,
  type InvitationStatusFilter,
} from '../api/invitations-api';
import { InvitationCreateDialog } from '../components/invitation-create-dialog';
import { InvitationRevokeDialog } from '../components/invitation-revoke-dialog';
import { InvitationTokenDialog } from '../components/invitation-token-dialog';
import { InvitationsTable } from '../components/invitations-table';
import { InvitationsToolbar } from '../components/invitations-toolbar';
import { useInvitationsList } from '../hooks/use-invitations';

function parsePageParam(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw)) {
    return 1;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
}

function parseStatusParam(raw: string | null): InvitationStatusFilter {
  if (
    raw === 'PENDING' ||
    raw === 'ACCEPTED' ||
    raw === 'REVOKED' ||
    raw === 'EXPIRED'
  ) {
    return raw;
  }
  return 'ALL';
}

export function InvitationsPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const authStatus = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const rawOrganizationId = searchParams.get('organizationId');
  const page = parsePageParam(searchParams.get('page'));
  const statusFilter = parseStatusParam(searchParams.get('status'));

  const [createOpen, setCreateOpen] = useState(false);
  const [tokenToShow, setTokenToShow] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<InvitationResponse | null>(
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

  const roleOptions = useMemo<readonly MembershipRole[]>(
    () =>
      targetOrganization
        ? getOrganizationRoleOptions(actor, targetOrganization.type)
        : [],
    [actor, targetOrganization],
  );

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
    (sessionCtx.scope === 'MSP' && sessionCtx.role === 'MSP_ADMIN') ||
    (sessionCtx.scope === 'PLATFORM' &&
      sessionCtx.platformRole === 'PLATFORM_ADMIN');

  const canCreate =
    can(targetCtx, 'invitations', 'create') && !resolution.isLoading;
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

  const listQuery = useInvitationsList({
    organizationId: targetOrganization?.id ?? null,
    page,
    limit: INVITATIONS_PAGE_SIZE,
    ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
  });

  const handleOrganizationSelect = useCallback(
    (organization: TargetOrganizationContext) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('organizationId', organization.id);
        next.delete('page');
        return next;
      });
    },
    [setSearchParams],
  );

  const handleStatusChange = useCallback(
    (nextStatus: InvitationStatusFilter) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (nextStatus === 'ALL') {
          next.delete('status');
        } else {
          next.set('status', nextStatus);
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

  const isPlatformWithoutMsp =
    sessionCtx.scope === 'PLATFORM' &&
    sessionCtx.platformRole === 'PLATFORM_ADMIN' &&
    !resolution.isLoading &&
    !targetOrganization &&
    !resolution.error &&
    !resolution.isError;

  const hasActiveFilters = statusFilter !== 'ALL';

  const handleResetFilters = useCallback(() => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('status');
      next.delete('page');
      return next;
    });
  }, [setSearchParams]);

  return (
    <section className="space-y-6">
      <PageHeader
        title="Invitaciones"
        description="Creá y gestioná invitaciones para usuarios de la organización objetivo."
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
          <InvitationsToolbar
            organization={targetOrganization}
            canSelectOrganization={canSelectOrganization}
            isResolvingOrganization={resolution.isLoading}
            onOrganizationSelect={handleOrganizationSelect}
            statusFilter={statusFilter}
            onStatusChange={handleStatusChange}
            canCreate={canCreate && roleOptions.length > 0}
            onCreateClick={() => setCreateOpen(true)}
            hasActiveFilters={hasActiveFilters}
            onResetFilters={handleResetFilters}
          />

          {isPlatformWithoutMsp && (
            <Alert>
              <AlertTitle>No hay organizaciones MSP disponibles</AlertTitle>
              <AlertDescription>
                No se encontraron organizaciones MSP para crear invitaciones.
              </AlertDescription>
            </Alert>
          )}

          {isSuspended && (
            <Alert variant="warning">
              <AlertTriangleIcon className="size-4" aria-hidden="true" />
              <AlertTitle>Organización suspendida</AlertTitle>
              <AlertDescription>
                La organización objetivo está suspendida. Podés consultar las
                invitaciones, pero no crear nuevas ni revocarlas.
              </AlertDescription>
            </Alert>
          )}

          {targetOrganization ? (
            <InvitationsTable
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
              onRevoke={(invitation) => setRevokeTarget(invitation)}
            />
          ) : resolution.isLoading ? (
            <div
              aria-label="Cargando invitaciones"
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
          ) : !isPlatformWithoutMsp ? (
            <div className="border-border bg-bg-surface flex flex-col items-center justify-center rounded-lg border px-6 py-12 text-center shadow-xs">
              <h2 className="text-text-primary text-base font-semibold">
                No hay una organización objetivo disponible
              </h2>
              <p className="text-text-secondary mt-1 max-w-md text-sm">
                Seleccioná o resolvé una organización para administrar sus
                invitaciones.
              </p>
            </div>
          ) : null}
        </>
      )}

      {targetOrganization && (
        <>
          <InvitationCreateDialog
            open={createOpen}
            onOpenChange={setCreateOpen}
            organization={targetOrganization}
            roleOptions={roleOptions}
            onCreated={(response) => {
              setTokenToShow(response.invitationToken);
            }}
          />

          <InvitationTokenDialog
            open={tokenToShow !== null}
            onOpenChange={(open) => {
              if (!open) {
                setTokenToShow(null);
              }
            }}
            token={tokenToShow}
          />

          <InvitationRevokeDialog
            open={revokeTarget !== null}
            onOpenChange={(open) => {
              if (!open) {
                setRevokeTarget(null);
              }
            }}
            invitation={revokeTarget}
            organizationName={targetOrganization.name}
          />
        </>
      )}
    </section>
  );
}
