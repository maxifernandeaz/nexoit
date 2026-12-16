import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { OrganizationResponse } from '@/api/generated';
import { PageHeader } from '@/components/shared/page-header';
import { buildPermissionContext, can } from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import {
  ORGANIZATIONS_PAGE_SIZE,
  type OrganizationStatusFilter,
} from '../api/organizations-api';
import {
  OrganizationActionDialogs,
  type OrganizationPendingAction,
} from '../components/organization-action-dialogs';
import { OrganizationDetailSheet } from '../components/organization-detail-sheet';
import { OrganizationFormDialog } from '../components/organization-form-dialog';
import { OrganizationsTable } from '../components/organizations-table';
import { OrganizationsToolbar } from '../components/organizations-toolbar';
import { useOrganizationsList } from '../hooks/use-organizations';

function parsePageParam(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw)) {
    return 1;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
}

function parseStatusParam(raw: string | null): OrganizationStatusFilter {
  if (raw === 'ACTIVE' || raw === 'SUSPENDED') {
    return raw;
  }
  return 'ALL';
}

function parseSearchParam(raw: string | null): string {
  return raw ? raw.trim() : '';
}

interface FormDialogState {
  open: boolean;
  mode: 'create' | 'edit';
  organization: OrganizationResponse | null;
}

export function OrganizationsPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const authStatus = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const page = parsePageParam(searchParams.get('page'));
  const statusFilter = parseStatusParam(searchParams.get('status'));
  const search = parseSearchParam(searchParams.get('search'));

  const [formDialog, setFormDialog] = useState<FormDialogState>({
    open: false,
    mode: 'create',
    organization: null,
  });
  const [detailOrganizationId, setDetailOrganizationId] = useState<
    string | null
  >(null);
  const [pendingAction, setPendingAction] =
    useState<OrganizationPendingAction | null>(null);

  const sessionCtx = useMemo(
    () =>
      buildPermissionContext({
        status: authStatus,
        user,
        activeOrganization,
      }),
    [authStatus, user, activeOrganization],
  );

  const canCreate = can(sessionCtx, 'organizations', 'create');

  const listQuery = useOrganizationsList({
    page,
    limit: ORGANIZATIONS_PAGE_SIZE,
    ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
    ...(search ? { search } : {}),
  });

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

  const handleStatusChange = useCallback(
    (nextStatus: OrganizationStatusFilter) => {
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

  const subtitle =
    sessionCtx.scope === 'PLATFORM'
      ? 'Administrá las organizaciones MSP registradas en la plataforma.'
      : 'Administrá tu organización MSP y tus empresas cliente asociadas.';

  const hasActiveFilters = Boolean(search) || statusFilter !== 'ALL';

  const handleResetFilters = useCallback(() => {
    setSearchParams(new URLSearchParams(), { replace: true });
  }, [setSearchParams]);

  return (
    <section className="space-y-6">
      <PageHeader title="Organizaciones" description={subtitle} />

      <OrganizationsToolbar
        search={search}
        status={statusFilter}
        canCreate={canCreate}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        onSearchChange={handleSearchChange}
        onStatusChange={handleStatusChange}
        onCreateClick={() =>
          setFormDialog({
            open: true,
            mode: 'create',
            organization: null,
          })
        }
      />

      <OrganizationsTable
        items={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        page={page}
        hasActiveFilters={hasActiveFilters}
        isLoading={listQuery.isLoading}
        isError={listQuery.isError}
        error={listQuery.error}
        onRetry={() => void listQuery.refetch()}
        onPageChange={handlePageChange}
        onResetToFirstPage={handleResetToFirstPage}
        onViewDetail={(org) => setDetailOrganizationId(org.id)}
        onEdit={(org) =>
          setFormDialog({
            open: true,
            mode: 'edit',
            organization: org,
          })
        }
        onSuspend={(org) =>
          setPendingAction({ type: 'suspend', organization: org })
        }
        onReactivate={(org) =>
          setPendingAction({ type: 'reactivate', organization: org })
        }
        onDelete={(org) =>
          setPendingAction({ type: 'delete', organization: org })
        }
      />

      <OrganizationFormDialog
        open={formDialog.open}
        onOpenChange={(open) =>
          setFormDialog((prev) => ({
            ...prev,
            open,
            organization: open ? prev.organization : null,
          }))
        }
        mode={formDialog.mode}
        organization={formDialog.organization}
        onNotFound={() => setDetailOrganizationId(null)}
      />

      <OrganizationDetailSheet
        organizationId={detailOrganizationId}
        open={Boolean(detailOrganizationId)}
        onOpenChange={(open) => {
          if (!open) {
            setDetailOrganizationId(null);
          }
        }}
        onEdit={(org) =>
          setFormDialog({
            open: true,
            mode: 'edit',
            organization: org,
          })
        }
        onSuspend={(org) =>
          setPendingAction({ type: 'suspend', organization: org })
        }
        onReactivate={(org) =>
          setPendingAction({ type: 'reactivate', organization: org })
        }
        onDelete={(org) =>
          setPendingAction({ type: 'delete', organization: org })
        }
      />

      <OrganizationActionDialogs
        pendingAction={pendingAction}
        onClose={() => setPendingAction(null)}
        onDeleted={(deletedId) => {
          if (detailOrganizationId === deletedId) {
            setDetailOrganizationId(null);
          }
        }}
        onNotFound={() => setDetailOrganizationId(null)}
      />
    </section>
  );
}
