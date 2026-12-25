import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { AlertCircleIcon, AlertTriangleIcon } from 'lucide-react';
import { isApiError } from '@/api/error-normalizer';
import { PageHeader } from '@/components/shared/page-header';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { TargetOrganizationSelector } from '@/features/organizations/components/target-organization-selector';
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { buildPermissionContext, can } from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import { DashboardAssetsSection } from '../components/dashboard-assets-section';
import { DashboardKpiGrid } from '../components/dashboard-kpi-grid';
import { DashboardMaintenanceSection } from '../components/dashboard-maintenance-section';
import { DashboardOrganizationsSection } from '../components/dashboard-organizations-section';
import { DashboardSkeleton } from '../components/dashboard-skeleton';
import { DashboardTicketsSection } from '../components/dashboard-tickets-section';
import { useDashboardSummary } from '../hooks/use-dashboard';
import { useDashboardClientFilter } from '../hooks/use-dashboard-client-filter';

export function DashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const authStatus = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const rawOrganizationId = searchParams.get('organizationId');
  const clientFilter = useDashboardClientFilter(rawOrganizationId);

  const clearOrganizationParam = useCallback(() => {
    setSearchParams(
      (prev) => {
        if (!prev.has('organizationId')) {
          return prev;
        }
        const next = new URLSearchParams(prev);
        next.delete('organizationId');
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  const setOrganizationParam = useCallback(
    (organizationId: string | null) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (organizationId) {
            next.set('organizationId', organizationId);
          } else {
            next.delete('organizationId');
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  useEffect(() => {
    if (!clientFilter.isMspSession || !rawOrganizationId) {
      return;
    }

    if (
      clientFilter.hasInvalidOrganizationIdParam ||
      (!clientFilter.isLoading &&
        !clientFilter.isError &&
        clientFilter.selectedOrganizationId === null)
    ) {
      clearOrganizationParam();
    }
  }, [
    clearOrganizationParam,
    clientFilter.hasInvalidOrganizationIdParam,
    clientFilter.isError,
    clientFilter.isLoading,
    clientFilter.isMspSession,
    clientFilter.selectedOrganizationId,
    rawOrganizationId,
  ]);

  const queryOrganizationId = clientFilter.isMspSession
    ? clientFilter.selectedOrganizationId
    : null;
  const isFilterReady = !clientFilter.isLoading && !clientFilter.isError;

  const dashboardQuery = useDashboardSummary(
    queryOrganizationId,
    isFilterReady,
  );

  const isDashboardNotFoundForFilter =
    dashboardQuery.isError &&
    isApiError(dashboardQuery.error) &&
    dashboardQuery.error.status === 404 &&
    clientFilter.isMspSession &&
    Boolean(rawOrganizationId);

  useEffect(() => {
    if (isDashboardNotFoundForFilter) {
      clearOrganizationParam();
    }
  }, [clearOrganizationParam, isDashboardNotFoundForFilter]);

  const permissionContext = buildPermissionContext(
    {
      status: authStatus,
      user,
      activeOrganization,
    },
    clientFilter.selectedOrganization
      ? {
          id: clientFilter.selectedOrganization.id,
          type: clientFilter.selectedOrganization.type,
          status: clientFilter.selectedOrganization.status,
        }
      : null,
  );

  const canReadOrganizations = can(permissionContext, 'organizations', 'read');
  const isClientUser = activeOrganization?.role === 'CLIENT_USER';

  const handleSelectTargetOrganization = useCallback(
    (organization: TargetOrganizationContext) => {
      setOrganizationParam(organization.id);
    },
    [setOrganizationParam],
  );

  const headerDescription = (() => {
    if (clientFilter.isMspSession) {
      if (clientFilter.selectedOrganization) {
        return `Resumen operativo de ${clientFilter.selectedOrganization.name}`;
      }
      return 'Resumen operativo agregado de clientes MSP';
    }
    if (activeOrganization) {
      return `Resumen operativo de ${activeOrganization.name}`;
    }
    return 'Resumen operativo';
  })();

  const clientSelectorControl = clientFilter.canSelectClient ? (
    <div className="w-full sm:w-72">
      {clientFilter.isMspAdmin ? (
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground">
              Empresa cliente
            </span>
            {clientFilter.selectedOrganizationId ? (
              <button
                type="button"
                onClick={clearOrganizationParam}
                className="text-xs font-medium text-primary hover:underline"
              >
                Ver todas
              </button>
            ) : null}
          </div>
          <TargetOrganizationSelector
            organization={clientFilter.selectedOrganization}
            canSelect={true}
            isResolving={clientFilter.isLoading}
            onSelect={handleSelectTargetOrganization}
            typeFilter="CLIENT"
            emptyLabel="Todas las empresas cliente"
            autoSelectSingle={false}
            label={null}
          />
        </div>
      ) : null}

      {clientFilter.isMspTechnician ? (
        <div>
          <Label
            htmlFor="dashboard-client-filter"
            className="mb-1.5 block text-xs font-medium text-foreground"
          >
            Empresa cliente
          </Label>
          <Select
            id="dashboard-client-filter"
            aria-label="Filtrar por empresa cliente"
            value={clientFilter.selectedOrganizationId ?? ''}
            onChange={(event) => {
              const value = event.target.value;
              setOrganizationParam(value || null);
            }}
          >
            <option value="">Todas las empresas cliente</option>
            {clientFilter.technicianClientOptions.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </Select>
        </div>
      ) : null}
    </div>
  ) : null;

  const isTargetSuspended =
    clientFilter.selectedOrganization?.status === 'SUSPENDED';

  const isLoadingView =
    clientFilter.isLoading ||
    (isFilterReady && dashboardQuery.isLoading) ||
    isDashboardNotFoundForFilter;

  const data = dashboardQuery.data;
  const linkOrganizationId =
    clientFilter.isMspSession && data ? data.organizationId : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description={headerDescription}
        actions={clientSelectorControl}
      />

      {isTargetSuspended && clientFilter.selectedOrganization ? (
        <Alert className="border-amber-200 bg-amber-50 text-amber-900">
          <AlertTriangleIcon
            className="size-4 text-amber-600"
            aria-hidden="true"
          />
          <AlertTitle>Organización cliente suspendida</AlertTitle>
          <AlertDescription>
            {clientFilter.selectedOrganization.name} se encuentra suspendida.
            Las métricas mostradas son de solo lectura.
          </AlertDescription>
        </Alert>
      ) : null}

      {clientFilter.isError ? (
        <Alert variant="destructive">
          <AlertCircleIcon className="size-4" aria-hidden="true" />
          <AlertTitle>No pudimos cargar el filtro de organización</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>{formatApiErrorMessage(clientFilter.error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={clientFilter.retry}
            >
              Reintentar
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {!clientFilter.isError &&
      dashboardQuery.isError &&
      !isDashboardNotFoundForFilter ? (
        <Alert variant="destructive">
          <AlertCircleIcon className="size-4" aria-hidden="true" />
          <AlertTitle>No pudimos cargar el resumen del dashboard</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>{formatApiErrorMessage(dashboardQuery.error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void dashboardQuery.refetch()}
            >
              Reintentar
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {isLoadingView ? <DashboardSkeleton /> : null}

      {!isLoadingView &&
      !clientFilter.isError &&
      !dashboardQuery.isError &&
      data ? (
        <div className="space-y-6">
          <DashboardKpiGrid
            data={data}
            organizationId={linkOrganizationId}
            canReadOrganizations={canReadOrganizations}
          />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {data.organizations !== null ? (
              <DashboardOrganizationsSection
                organizations={data.organizations}
                canReadOrganizations={canReadOrganizations}
              />
            ) : null}

            <DashboardTicketsSection
              tickets={data.tickets}
              organizationId={linkOrganizationId}
              isClientUser={isClientUser}
            />

            <DashboardMaintenanceSection
              maintenance={data.maintenance}
              organizationId={linkOrganizationId}
            />

            <DashboardAssetsSection
              assets={data.assets}
              organizationId={linkOrganizationId}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
