import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AlertCircleIcon, AlertTriangleIcon, LaptopIcon } from 'lucide-react';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import type {
  AssetCategory,
  AssetResponse,
  AssetStatus,
} from '@/api/generated';
import { PageHeader } from '@/components/shared/page-header';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  TARGET_ORGANIZATIONS_PAGE_SIZE,
  useTargetOrganizationsList,
  type TargetOrganizationContext,
} from '@/features/organizations/hooks/use-target-organizations';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import {
  buildPermissionContext,
  can,
  canAssignAsset,
  type PermissionContext,
} from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import { ASSETS_PAGE_SIZE, type AssignmentFilter } from '../api/assets-api';
import { AssetDeleteDialog } from '../components/asset-delete-dialog';
import { AssetDetailSheet } from '../components/asset-detail-sheet';
import { AssetFormDialog } from '../components/asset-form-dialog';
import { AssetsTable } from '../components/assets-table';
import { AssetsToolbar } from '../components/assets-toolbar';
import { useAssetsList } from '../hooks/use-assets';
import { useAssetsTargetOrganization } from '../hooks/use-assets-target-organization';
import { ASSET_CATEGORIES, ASSET_STATUSES } from '../schemas/asset-schema';

type AssetFormState =
  | { mode: 'create' }
  | { mode: 'edit'; asset: AssetResponse }
  | null;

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

function parseCategoryParam(raw: string | null): AssetCategory | 'ALL' {
  if (!raw) {
    return 'ALL';
  }
  return ASSET_CATEGORIES.find((category) => category === raw) ?? 'ALL';
}

function parseStatusParam(raw: string | null): AssetStatus | 'ALL' {
  if (!raw) {
    return 'ALL';
  }
  return ASSET_STATUSES.find((status) => status === raw) ?? 'ALL';
}

function parseAssignmentParam(raw: string | null): AssignmentFilter {
  if (raw === 'ASSIGNED' || raw === 'UNASSIGNED') {
    return raw;
  }
  return 'ALL';
}

export function AssetsPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const authStatus = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const rawOrganizationId = searchParams.get('organizationId');
  const page = parsePageParam(searchParams.get('page'));
  const search = parseSearchParam(searchParams.get('search'));
  const category = parseCategoryParam(searchParams.get('category'));
  const statusFilter = parseStatusParam(searchParams.get('status'));
  const assignment = parseAssignmentParam(searchParams.get('assignment'));

  const [formState, setFormState] = useState<AssetFormState>(null);
  const [detailAssetId, setDetailAssetId] = useState<string | null>(null);
  const [deleteAsset, setDeleteAsset] = useState<AssetResponse | null>(null);

  const sessionCtx = useMemo(
    () =>
      buildPermissionContext({
        status: authStatus,
        user,
        activeOrganization,
      }),
    [authStatus, user, activeOrganization],
  );

  const canSelectOrganization =
    sessionCtx.scope === 'MSP' &&
    (sessionCtx.role === 'MSP_ADMIN' || sessionCtx.role === 'MSP_TECHNICIAN');

  const resolution = useAssetsTargetOrganization(rawOrganizationId);
  const targetOrganization = resolution.organization;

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

  const isSuspended = targetOrganization?.status === 'SUSPENDED';
  const canCreate = can(targetCtx, 'assets', 'create');
  const canAssign = canAssignAsset(targetCtx);

  const canCreateIfActive = useMemo(() => {
    if (!targetOrganization || !isSuspended) {
      return false;
    }
    const nonSuspendedCtx = buildPermissionContext(
      { status: authStatus, user, activeOrganization },
      {
        id: targetOrganization.id,
        type: targetOrganization.type,
        status: null,
      },
    );
    return can(nonSuspendedCtx, 'assets', 'create');
  }, [authStatus, user, activeOrganization, targetOrganization, isSuspended]);

  const showCreateButton =
    targetOrganization !== null && (canCreate || (isSuspended && canCreateIfActive));

  const mspClientsQuery = useTargetOrganizationsList(
    { page: 1, limit: TARGET_ORGANIZATIONS_PAGE_SIZE },
    canSelectOrganization,
  );

  const hasNoClientsAvailable =
    canSelectOrganization &&
    mspClientsQuery.isSuccess &&
    mspClientsQuery.data.items.filter((item) => item.type === 'CLIENT')
      .length === 0;

  const notifiedDiscardedRef = useRef<string | null>(null);

  useEffect(() => {
    const discardedError = resolution.discardedError;
    if (!isApiError(discardedError)) {
      return;
    }
    if (discardedError.status !== 404 && discardedError.status !== 403) {
      return;
    }

    const key = `${discardedError.status}:${discardedError.message}`;
    if (notifiedDiscardedRef.current === key) {
      return;
    }

    notifiedDiscardedRef.current = key;
    toast.error(discardedError.message || 'Empresa cliente no encontrada');
  }, [resolution.discardedError]);

  const listQuery = useAssetsList({
    organizationId: targetOrganization?.id ?? null,
    page,
    limit: ASSETS_PAGE_SIZE,
    ...(category !== 'ALL' ? { category } : {}),
    ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
    ...(assignment === 'ASSIGNED'
      ? { unassigned: false }
      : assignment === 'UNASSIGNED'
        ? { unassigned: true }
        : {}),
    ...(search ? { search } : {}),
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

  const handleCategoryChange = useCallback(
    (nextCategory: AssetCategory | 'ALL') => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (nextCategory === 'ALL') {
          next.delete('category');
        } else {
          next.set('category', nextCategory);
        }
        next.delete('page');
        return next;
      });
    },
    [setSearchParams],
  );

  const handleStatusChange = useCallback(
    (nextStatus: AssetStatus | 'ALL') => {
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

  const handleAssignmentChange = useCallback(
    (nextAssignment: AssignmentFilter) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (nextAssignment === 'ALL') {
          next.delete('assignment');
        } else {
          next.set('assignment', nextAssignment);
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
    Boolean(search) ||
    category !== 'ALL' ||
    statusFilter !== 'ALL' ||
    assignment !== 'ALL';

  const handleResetFilters = useCallback(() => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('search');
      next.delete('category');
      next.delete('status');
      next.delete('assignment');
      next.delete('page');
      return next;
    });
  }, [setSearchParams]);

  return (
    <section className="space-y-6">
      <PageHeader
        title="Inventario IT"
        description="Administrá los activos tecnológicos, asignaciones y estados por empresa cliente."
      />

      {resolution.isError ? (
        <Alert variant="destructive">
          <AlertCircleIcon className="size-4" />
          <AlertTitle>No pudimos resolver la empresa cliente</AlertTitle>
          <AlertDescription className="mt-2 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>{formatApiErrorMessage(resolution.error)}</span>
            <Button variant="outline" size="sm" onClick={resolution.retry}>
              Reintentar
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <AssetsToolbar
            organization={targetOrganization}
            canSelectOrganization={canSelectOrganization}
            isResolvingOrganization={resolution.isLoading}
            onOrganizationSelect={handleOrganizationSelect}
            search={search}
            onSearchChange={handleSearchChange}
            category={category}
            onCategoryChange={handleCategoryChange}
            status={statusFilter}
            onStatusChange={handleStatusChange}
            assignment={assignment}
            onAssignmentChange={handleAssignmentChange}
            showCreateButton={showCreateButton}
            canCreate={canCreate}
            onCreateClick={() => setFormState({ mode: 'create' })}
            hasActiveFilters={hasActiveFilters}
            onResetFilters={handleResetFilters}
          />

          {isSuspended && (
            <Alert variant="warning">
              <AlertTriangleIcon className="size-4" />
              <AlertTitle>Organización suspendida</AlertTitle>
              <AlertDescription>
                La empresa cliente objetivo está suspendida. Podés consultar el
                inventario, pero las acciones de creación, edición y baja están
                deshabilitadas.
              </AlertDescription>
            </Alert>
          )}

          {targetOrganization ? (
            <AssetsTable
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
              onViewDetail={(asset) => setDetailAssetId(asset.id)}
              onEdit={(asset) => setFormState({ mode: 'edit', asset })}
              onDelete={(asset) => setDeleteAsset(asset)}
            />
          ) : resolution.isLoading ? (
            <div
              aria-label="Cargando activos"
              className="border-border bg-bg-surface space-y-3 rounded-lg border p-4 shadow-xs"
            >
              {Array.from({ length: 4 }).map((_, index) => (
                <div
                  key={index}
                  className="flex items-center justify-between gap-4"
                >
                  <Skeleton className="h-5 w-48" />
                  <Skeleton className="h-5 w-28" />
                  <Skeleton className="h-5 w-24" />
                  <Skeleton className="h-8 w-8" />
                </div>
              ))}
            </div>
          ) : (
            <div className="border-border bg-bg-surface flex flex-col items-center justify-center rounded-lg border px-6 py-12 text-center shadow-xs">
              <LaptopIcon
                aria-hidden="true"
                className="text-text-secondary mb-3 size-10 opacity-60"
              />
              <h2 className="text-text-primary text-base font-semibold">
                {hasNoClientsAvailable
                  ? 'No hay empresas cliente disponibles'
                  : 'Seleccioná una empresa cliente'}
              </h2>
              <p className="text-text-secondary mt-1 max-w-md text-sm">
                {hasNoClientsAvailable
                  ? 'Tu organización MSP todavía no tiene empresas cliente registradas para gestionar inventario.'
                  : 'Elegí una empresa cliente desde el selector superior para consultar y administrar su inventario IT.'}
              </p>
            </div>
          )}
        </>
      )}

      {targetOrganization && (
        <>
          <AssetFormDialog
            open={formState !== null}
            onOpenChange={(open) => {
              if (!open) {
                setFormState(null);
              }
            }}
            mode={formState?.mode ?? 'create'}
            asset={formState?.mode === 'edit' ? formState.asset : null}
            organization={targetOrganization}
            canAssign={canAssign}
            onNotFound={() => {
              setFormState(null);
            }}
          />

          <AssetDetailSheet
            assetId={detailAssetId}
            organization={targetOrganization}
            open={detailAssetId !== null}
            onOpenChange={(open) => {
              if (!open) {
                setDetailAssetId(null);
              }
            }}
            onEdit={(asset) => setFormState({ mode: 'edit', asset })}
            onDelete={(asset) => setDeleteAsset(asset)}
          />

          <AssetDeleteDialog
            open={deleteAsset !== null}
            onOpenChange={(open) => {
              if (!open) {
                setDeleteAsset(null);
              }
            }}
            asset={deleteAsset}
            onDeleted={(assetId) => {
              setDeleteAsset(null);
              if (detailAssetId === assetId) {
                setDetailAssetId(null);
              }
            }}
          />
        </>
      )}
    </section>
  );
}
