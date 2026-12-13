import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AlertCircleIcon, AlertTriangleIcon } from 'lucide-react';
import { toast } from 'sonner';
import type {
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceTaskResponse,
} from '@/api/generated';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { buildPermissionContext, can } from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import {
  MAINTENANCE_PAGE_SIZE,
  type ListMaintenanceTasksParams,
  type MaintenanceAssignmentFilter,
  type MaintenanceOverdueFilter,
} from '../api/maintenance-api';
import { MaintenanceCreateDialog } from '../components/maintenance-create-dialog';
import { MaintenanceDeleteDialog } from '../components/maintenance-delete-dialog';
import { MaintenanceDetailSheet } from '../components/maintenance-detail-sheet';
import { MaintenanceEditDialog } from '../components/maintenance-edit-dialog';
import {
  MaintenanceStatusActionDialog,
  type MaintenanceStatusActionMode,
} from '../components/maintenance-status-action-dialog';
import { MaintenanceTable } from '../components/maintenance-table';
import { MaintenanceToolbar } from '../components/maintenance-toolbar';
import {
  useMaintenanceList,
  useUpdateMaintenanceTask,
} from '../hooks/use-maintenance';
import { useMaintenanceClientFilter } from '../hooks/use-maintenance-client-filter';
import {
  MAINTENANCE_FREQUENCIES,
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_STATUSES,
} from '../schemas/maintenance-schema';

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

function parseStatusParam(raw: string | null): MaintenanceStatus | 'ALL' {
  if (!raw) {
    return 'ALL';
  }
  return MAINTENANCE_STATUSES.find((item) => item === raw) ?? 'ALL';
}

function parsePriorityParam(raw: string | null): MaintenancePriority | 'ALL' {
  if (!raw) {
    return 'ALL';
  }
  return MAINTENANCE_PRIORITIES.find((item) => item === raw) ?? 'ALL';
}

function parseFrequencyParam(
  raw: string | null,
): MaintenanceFrequency | 'ALL' {
  if (!raw) {
    return 'ALL';
  }
  return MAINTENANCE_FREQUENCIES.find((item) => item === raw) ?? 'ALL';
}

function parseOverdueParam(raw: string | null): MaintenanceOverdueFilter {
  if (raw === 'OVERDUE' || raw === 'ON_TIME') {
    return raw;
  }
  return 'ALL';
}

function parseAssignmentParam(
  raw: string | null,
): MaintenanceAssignmentFilter {
  if (raw === 'UNASSIGNED' || raw === 'MINE') {
    return raw;
  }
  return 'ALL';
}

export function MaintenancePage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const authStatus = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const rawOrganizationId = searchParams.get('organizationId');
  const page = parsePageParam(searchParams.get('page'));
  const search = parseSearchParam(searchParams.get('search'));
  const statusFilter = parseStatusParam(searchParams.get('status'));
  const priorityFilter = parsePriorityParam(searchParams.get('priority'));
  const frequencyFilter = parseFrequencyParam(searchParams.get('frequency'));
  const overdueFilter = parseOverdueParam(searchParams.get('overdue'));
  const assignmentFilter = parseAssignmentParam(
    searchParams.get('assignment'),
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [editingTask, setEditingTask] =
    useState<MaintenanceTaskResponse | null>(null);
  const [deletingTask, setDeletingTask] =
    useState<MaintenanceTaskResponse | null>(null);
  const [statusActionState, setStatusActionState] = useState<{
    task: MaintenanceTaskResponse;
    mode: MaintenanceStatusActionMode;
  } | null>(null);

  const clientFilter = useMaintenanceClientFilter(rawOrganizationId);
  const updateStatusMutation = useUpdateMaintenanceTask();

  useEffect(() => {
    if (
      clientFilter.isMspSession &&
      rawOrganizationId &&
      !clientFilter.isLoading &&
      !clientFilter.isError &&
      clientFilter.selectedOrganizationId === null
    ) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('organizationId');
          next.delete('page');
          return next;
        },
        { replace: true },
      );
    }
  }, [
    clientFilter.isMspSession,
    clientFilter.isLoading,
    clientFilter.isError,
    clientFilter.selectedOrganizationId,
    rawOrganizationId,
    setSearchParams,
  ]);

  const listParams: ListMaintenanceTasksParams = useMemo(() => {
    const base: ListMaintenanceTasksParams = {
      page,
      limit: MAINTENANCE_PAGE_SIZE,
    };

    if (clientFilter.isMspSession && clientFilter.selectedOrganizationId) {
      base.organizationId = clientFilter.selectedOrganizationId;
    }

    if (statusFilter !== 'ALL') {
      base.status = statusFilter;
    }

    if (priorityFilter !== 'ALL') {
      base.priority = priorityFilter;
    }

    if (frequencyFilter !== 'ALL') {
      base.frequency = frequencyFilter;
    }

    if (overdueFilter === 'OVERDUE') {
      base.overdue = true;
    } else if (overdueFilter === 'ON_TIME') {
      base.overdue = false;
    }

    if (clientFilter.isMspSession) {
      if (assignmentFilter === 'UNASSIGNED') {
        base.unassigned = true;
      } else if (assignmentFilter === 'MINE' && user?.id) {
        base.assignedToId = user.id;
      }
    }

    if (search) {
      base.search = search;
    }

    return base;
  }, [
    page,
    clientFilter.isMspSession,
    clientFilter.selectedOrganizationId,
    statusFilter,
    priorityFilter,
    frequencyFilter,
    overdueFilter,
    assignmentFilter,
    user?.id,
    search,
  ]);

  const listQuery = useMaintenanceList(
    listParams,
    !clientFilter.isLoading && !clientFilter.isError,
  );

  const firstLoadedOrg = listQuery.data?.items[0]?.organization ?? null;
  const resolvedTargetOrganization = useMemo(() => {
    if (!clientFilter.selectedOrganization) {
      return null;
    }
    if (
      !clientFilter.isMspSession &&
      clientFilter.selectedOrganization.status === null &&
      firstLoadedOrg &&
      firstLoadedOrg.id === clientFilter.selectedOrganization.id
    ) {
      return {
        ...clientFilter.selectedOrganization,
        status: firstLoadedOrg.status,
      };
    }
    return clientFilter.selectedOrganization;
  }, [
    clientFilter.isMspSession,
    clientFilter.selectedOrganization,
    firstLoadedOrg,
  ]);

  const isTargetSuspended =
    resolvedTargetOrganization?.status === 'SUSPENDED';

  const permissionContext = buildPermissionContext(
    {
      status: authStatus,
      user,
      activeOrganization,
    },
    resolvedTargetOrganization
      ? {
          id: resolvedTargetOrganization.id,
          type: resolvedTargetOrganization.type,
          status: resolvedTargetOrganization.status,
        }
      : null,
  );

  const canCreateTask = can(permissionContext, 'maintenance', 'create');

  const updateUrlParams = useCallback(
    (updater: (next: URLSearchParams) => void) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        updater(next);
        return next;
      });
    },
    [setSearchParams],
  );

  const handleSelectAdminOrganization = useCallback(
    (org: TargetOrganizationContext) => {
      updateUrlParams((next) => {
        next.set('organizationId', org.id);
        next.delete('page');
      });
    },
    [updateUrlParams],
  );

  const handleTechnicianOrganizationChange = useCallback(
    (organizationId: string | null) => {
      updateUrlParams((next) => {
        if (organizationId) {
          next.set('organizationId', organizationId);
        } else {
          next.delete('organizationId');
        }
        next.delete('page');
      });
    },
    [updateUrlParams],
  );

  const handleClearOrganization = useCallback(() => {
    updateUrlParams((next) => {
      next.delete('organizationId');
      next.delete('page');
    });
  }, [updateUrlParams]);

  const handleSearchChange = useCallback(
    (value: string) => {
      updateUrlParams((next) => {
        if (value) {
          next.set('search', value);
        } else {
          next.delete('search');
        }
        next.delete('page');
      });
    },
    [updateUrlParams],
  );

  const handleStatusChange = useCallback(
    (value: MaintenanceStatus | 'ALL') => {
      updateUrlParams((next) => {
        if (value === 'ALL') {
          next.delete('status');
        } else {
          next.set('status', value);
        }
        next.delete('page');
      });
    },
    [updateUrlParams],
  );

  const handlePriorityChange = useCallback(
    (value: MaintenancePriority | 'ALL') => {
      updateUrlParams((next) => {
        if (value === 'ALL') {
          next.delete('priority');
        } else {
          next.set('priority', value);
        }
        next.delete('page');
      });
    },
    [updateUrlParams],
  );

  const handleFrequencyChange = useCallback(
    (value: MaintenanceFrequency | 'ALL') => {
      updateUrlParams((next) => {
        if (value === 'ALL') {
          next.delete('frequency');
        } else {
          next.set('frequency', value);
        }
        next.delete('page');
      });
    },
    [updateUrlParams],
  );

  const handleOverdueChange = useCallback(
    (value: MaintenanceOverdueFilter) => {
      updateUrlParams((next) => {
        if (value === 'ALL') {
          next.delete('overdue');
        } else {
          next.set('overdue', value);
        }
        next.delete('page');
      });
    },
    [updateUrlParams],
  );

  const handleAssignmentChange = useCallback(
    (value: MaintenanceAssignmentFilter) => {
      updateUrlParams((next) => {
        if (value === 'ALL') {
          next.delete('assignment');
        } else {
          next.set('assignment', value);
        }
        next.delete('page');
      });
    },
    [updateUrlParams],
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      updateUrlParams((next) => {
        if (nextPage <= 1) {
          next.delete('page');
        } else {
          next.set('page', String(nextPage));
        }
      });
    },
    [updateUrlParams],
  );

  const handleResetFilters = useCallback(() => {
    updateUrlParams((next) => {
      next.delete('organizationId');
      next.delete('search');
      next.delete('status');
      next.delete('priority');
      next.delete('frequency');
      next.delete('overdue');
      next.delete('assignment');
      next.delete('page');
    });
  }, [updateUrlParams]);

  const handleStartTask = useCallback(
    async (task: MaintenanceTaskResponse) => {
      try {
        const updated = await updateStatusMutation.mutateAsync({
          id: task.id,
          payload: { status: 'IN_PROGRESS' },
        });
        toast.success(`Tarea ${updated.code} iniciada.`);
      } catch (error) {
        toast.error(formatApiErrorMessage(error));
      }
    },
    [updateStatusMutation],
  );

  const handleReturnToScheduled = useCallback(
    async (task: MaintenanceTaskResponse) => {
      try {
        const updated = await updateStatusMutation.mutateAsync({
          id: task.id,
          payload: { status: 'SCHEDULED' },
        });
        toast.success(`Tarea ${updated.code} devuelta a estado programada.`);
      } catch (error) {
        toast.error(formatApiErrorMessage(error));
      }
    },
    [updateStatusMutation],
  );

  const hasActiveFilters = Boolean(
    (clientFilter.isMspSession && clientFilter.selectedOrganizationId) ||
      search ||
      statusFilter !== 'ALL' ||
      priorityFilter !== 'ALL' ||
      frequencyFilter !== 'ALL' ||
      overdueFilter !== 'ALL' ||
      (clientFilter.isMspSession && assignmentFilter !== 'ALL'),
  );

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
          Mantenimiento preventivo
        </h1>
        <p className="text-text-secondary text-sm">
          {clientFilter.isMspSession
            ? 'Planificación, ejecución y recurrencia de tareas preventivas de tus empresas clientes.'
            : 'Seguimiento de tareas preventivas programadas para tu organización.'}
        </p>
      </div>

      {clientFilter.isError && (
        <Alert variant="destructive">
          <AlertCircleIcon className="size-4" aria-hidden="true" />
          <AlertTitle>No pudimos validar la organización cliente</AlertTitle>
          <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
      )}

      {isTargetSuspended && resolvedTargetOrganization && (
        <Alert>
          <AlertTriangleIcon className="size-4" aria-hidden="true" />
          <AlertTitle>Organización suspendida</AlertTitle>
          <AlertDescription>
            {resolvedTargetOrganization.name} está suspendida. Las tareas
            pueden consultarse, pero las operaciones de creación, edición y
            eliminación están deshabilitadas.
          </AlertDescription>
        </Alert>
      )}

      <MaintenanceToolbar
        isMspSession={clientFilter.isMspSession}
        isMspAdmin={clientFilter.isMspAdmin}
        isMspTechnician={clientFilter.isMspTechnician}
        selectedOrganization={resolvedTargetOrganization}
        selectedOrganizationId={clientFilter.selectedOrganizationId}
        isResolvingOrganization={clientFilter.isLoading}
        technicianClientOptions={clientFilter.technicianClientOptions}
        onOrganizationSelect={handleSelectAdminOrganization}
        onTechnicianOrganizationChange={handleTechnicianOrganizationChange}
        onClearOrganization={handleClearOrganization}
        search={search}
        onSearchChange={handleSearchChange}
        status={statusFilter}
        onStatusChange={handleStatusChange}
        priority={priorityFilter}
        onPriorityChange={handlePriorityChange}
        frequency={frequencyFilter}
        onFrequencyChange={handleFrequencyChange}
        overdue={overdueFilter}
        onOverdueChange={handleOverdueChange}
        assignment={assignmentFilter}
        onAssignmentChange={handleAssignmentChange}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        canCreate={canCreateTask}
        onCreateClick={() => setCreateOpen(true)}
      />

      <MaintenanceTable
        items={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        page={page}
        isMspSession={clientFilter.isMspSession}
        hasActiveFilters={hasActiveFilters}
        isLoading={clientFilter.isLoading || listQuery.isLoading}
        isError={!clientFilter.isError && listQuery.isError}
        error={listQuery.error}
        isMutatingStatus={updateStatusMutation.isPending}
        onRetry={() => void listQuery.refetch()}
        onPageChange={handlePageChange}
        onResetToFirstPage={() => handlePageChange(1)}
        onViewDetail={(task) => setDetailTaskId(task.id)}
        onEdit={(task) => setEditingTask(task)}
        onDelete={(task) => setDeletingTask(task)}
        onStartTask={(task) => void handleStartTask(task)}
        onReturnToScheduled={(task) => void handleReturnToScheduled(task)}
        onRequestComplete={(task) =>
          setStatusActionState({ task, mode: 'complete' })
        }
        onRequestCancel={(task) =>
          setStatusActionState({ task, mode: 'cancel' })
        }
      />

      <MaintenanceDetailSheet
        taskId={detailTaskId}
        onOpenChange={(open) => {
          if (!open) {
            setDetailTaskId(null);
          }
        }}
        onSelectTaskId={(taskId) => setDetailTaskId(taskId)}
        onEdit={(task) => setEditingTask(task)}
        onDelete={(task) => setDeletingTask(task)}
        onRequestComplete={(task) =>
          setStatusActionState({ task, mode: 'complete' })
        }
        onRequestCancel={(task) =>
          setStatusActionState({ task, mode: 'cancel' })
        }
      />

      <MaintenanceStatusActionDialog
        task={statusActionState?.task ?? null}
        mode={statusActionState?.mode ?? null}
        onOpenChange={(open) => {
          if (!open) {
            setStatusActionState(null);
          }
        }}
      />

      <MaintenanceCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        isMspSession={clientFilter.isMspSession}
        isMspAdmin={clientFilter.isMspAdmin}
        isMspTechnician={clientFilter.isMspTechnician}
        initialOrganization={resolvedTargetOrganization}
        technicianClientOptions={clientFilter.technicianClientOptions}
        onCreated={(created) => setDetailTaskId(created.id)}
      />

      <MaintenanceEditDialog
        open={Boolean(editingTask)}
        onOpenChange={(open) => {
          if (!open) {
            setEditingTask(null);
          }
        }}
        task={editingTask}
      />

      <MaintenanceDeleteDialog
        open={Boolean(deletingTask)}
        onOpenChange={(open) => {
          if (!open) {
            setDeletingTask(null);
          }
        }}
        task={deletingTask}
        onDeleted={(deletedId) => {
          if (detailTaskId === deletedId) {
            setDetailTaskId(null);
          }
        }}
      />
    </div>
  );
}
