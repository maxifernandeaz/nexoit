import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AlertCircleIcon, AlertTriangleIcon } from 'lucide-react';
import { toast } from 'sonner';
import type {
  TicketCategory,
  TicketPriority,
  TicketResponse,
  TicketStatus,
} from '@/api/generated';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { buildPermissionContext, can } from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import {
  TICKETS_PAGE_SIZE,
  type AssignmentFilter,
  type ListTicketsParams,
} from '../api/tickets-api';
import { TicketCreateDialog } from '../components/ticket-create-dialog';
import { TicketDeleteDialog } from '../components/ticket-delete-dialog';
import { TicketDetailSheet } from '../components/ticket-detail-sheet';
import { TicketEditDialog } from '../components/ticket-edit-dialog';
import { TicketsTable } from '../components/tickets-table';
import { TicketsToolbar } from '../components/tickets-toolbar';
import { useTicketsList } from '../hooks/use-tickets';
import { useTicketsClientFilter } from '../hooks/use-tickets-client-filter';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
} from '../schemas/ticket-schema';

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

function parseStatusParam(raw: string | null): TicketStatus | 'ALL' {
  if (!raw) {
    return 'ALL';
  }
  return TICKET_STATUSES.find((item) => item === raw) ?? 'ALL';
}

function parsePriorityParam(raw: string | null): TicketPriority | 'ALL' {
  if (!raw) {
    return 'ALL';
  }
  return TICKET_PRIORITIES.find((item) => item === raw) ?? 'ALL';
}

function parseCategoryParam(raw: string | null): TicketCategory | 'ALL' {
  if (!raw) {
    return 'ALL';
  }
  return TICKET_CATEGORIES.find((item) => item === raw) ?? 'ALL';
}

function parseAssignmentParam(raw: string | null): AssignmentFilter {
  if (raw === 'UNASSIGNED' || raw === 'MINE') {
    return raw;
  }
  return 'ALL';
}

export function TicketsPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const authStatus = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const rawOrganizationId = searchParams.get('organizationId');
  const page = parsePageParam(searchParams.get('page'));
  const search = parseSearchParam(searchParams.get('search'));
  const statusFilter = parseStatusParam(searchParams.get('status'));
  const priorityFilter = parsePriorityParam(searchParams.get('priority'));
  const categoryFilter = parseCategoryParam(searchParams.get('category'));
  const assignmentFilter = parseAssignmentParam(searchParams.get('assignment'));

  const [createOpen, setCreateOpen] = useState(false);
  const [detailTicketId, setDetailTicketId] = useState<string | null>(null);
  const [initialClientAction, setInitialClientAction] = useState<
    'close' | 'reopen' | null
  >(null);
  const [editingTicket, setEditingTicket] = useState<TicketResponse | null>(
    null,
  );
  const [deletingTicket, setDeletingTicket] = useState<TicketResponse | null>(
    null,
  );

  const clientFilter = useTicketsClientFilter(rawOrganizationId);

  useEffect(() => {
    if (clientFilter.discardedError && rawOrganizationId) {
      toast.info(
        'La empresa cliente indicada en la URL ya no está disponible. Mostrando todos los clientes.',
      );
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
  }, [clientFilter.discardedError, rawOrganizationId, setSearchParams]);

  const currentUserId = user?.id ?? null;

  const listParams: ListTicketsParams = useMemo(() => {
    const params: ListTicketsParams = {
      page,
      limit: TICKETS_PAGE_SIZE,
    };

    if (clientFilter.isMspSession && clientFilter.selectedOrganizationId) {
      params.organizationId = clientFilter.selectedOrganizationId;
    }

    if (statusFilter !== 'ALL') {
      params.status = statusFilter;
    }

    if (priorityFilter !== 'ALL') {
      params.priority = priorityFilter;
    }

    if (categoryFilter !== 'ALL') {
      params.category = categoryFilter;
    }

    if (clientFilter.isMspSession) {
      if (assignmentFilter === 'UNASSIGNED') {
        params.unassigned = true;
      } else if (assignmentFilter === 'MINE' && currentUserId) {
        params.assignedToId = currentUserId;
      }
    }

    if (search) {
      params.search = search;
    }

    return params;
  }, [
    page,
    clientFilter.isMspSession,
    clientFilter.selectedOrganizationId,
    statusFilter,
    priorityFilter,
    categoryFilter,
    assignmentFilter,
    currentUserId,
    search,
  ]);

  const ticketsQuery = useTicketsList(
    listParams,
    !clientFilter.isLoading && !clientFilter.isError,
  );

  const firstItemOrgStatus =
    ticketsQuery.data?.items[0]?.organization.status ?? null;

  const isTargetClientSuspended =
    clientFilter.selectedOrganization?.status === 'SUSPENDED' ||
    (!clientFilter.isMspSession && firstItemOrgStatus === 'SUSPENDED') ||
    (clientFilter.isMspTechnician &&
      clientFilter.selectedOrganizationId !== null &&
      firstItemOrgStatus === 'SUSPENDED');

  const createCtx = useMemo(
    () =>
      buildPermissionContext(
        { status: authStatus, user, activeOrganization },
        clientFilter.selectedOrganization
          ? {
              id: clientFilter.selectedOrganization.id,
              type: clientFilter.selectedOrganization.type,
              status: isTargetClientSuspended
                ? 'SUSPENDED'
                : clientFilter.selectedOrganization.status,
            }
          : null,
      ),
    [
      authStatus,
      user,
      activeOrganization,
      clientFilter.selectedOrganization,
      isTargetClientSuspended,
    ],
  );

  const canCreate =
    !isTargetClientSuspended && can(createCtx, 'tickets', 'create');

  const updateSearchParams = useCallback(
    (updater: (next: URLSearchParams) => void) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          updater(next);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const handleOrganizationSelect = useCallback(
    (organization: TargetOrganizationContext) => {
      updateSearchParams((next) => {
        next.set('organizationId', organization.id);
        next.delete('page');
      });
    },
    [updateSearchParams],
  );

  const handleTechnicianOrganizationChange = useCallback(
    (organizationId: string | null) => {
      updateSearchParams((next) => {
        if (organizationId) {
          next.set('organizationId', organizationId);
        } else {
          next.delete('organizationId');
        }
        next.delete('page');
      });
    },
    [updateSearchParams],
  );

  const handleClearOrganization = useCallback(() => {
    updateSearchParams((next) => {
      next.delete('organizationId');
      next.delete('page');
    });
  }, [updateSearchParams]);

  const handleSearchChange = useCallback(
    (value: string) => {
      updateSearchParams((next) => {
        if (value) {
          next.set('search', value);
        } else {
          next.delete('search');
        }
        next.delete('page');
      });
    },
    [updateSearchParams],
  );

  const handleStatusChange = useCallback(
    (value: TicketStatus | 'ALL') => {
      updateSearchParams((next) => {
        if (value !== 'ALL') {
          next.set('status', value);
        } else {
          next.delete('status');
        }
        next.delete('page');
      });
    },
    [updateSearchParams],
  );

  const handlePriorityChange = useCallback(
    (value: TicketPriority | 'ALL') => {
      updateSearchParams((next) => {
        if (value !== 'ALL') {
          next.set('priority', value);
        } else {
          next.delete('priority');
        }
        next.delete('page');
      });
    },
    [updateSearchParams],
  );

  const handleCategoryChange = useCallback(
    (value: TicketCategory | 'ALL') => {
      updateSearchParams((next) => {
        if (value !== 'ALL') {
          next.set('category', value);
        } else {
          next.delete('category');
        }
        next.delete('page');
      });
    },
    [updateSearchParams],
  );

  const handleAssignmentChange = useCallback(
    (value: AssignmentFilter) => {
      updateSearchParams((next) => {
        if (value !== 'ALL') {
          next.set('assignment', value);
        } else {
          next.delete('assignment');
        }
        next.delete('page');
      });
    },
    [updateSearchParams],
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      updateSearchParams((next) => {
        if (nextPage <= 1) {
          next.delete('page');
        } else {
          next.set('page', String(nextPage));
        }
      });
    },
    [updateSearchParams],
  );

  const handleResetFilters = useCallback(() => {
    setSearchParams(new URLSearchParams(), { replace: true });
  }, [setSearchParams]);

  const hasActiveFilters = Boolean(
    (clientFilter.isMspSession && clientFilter.selectedOrganizationId) ||
    search ||
    statusFilter !== 'ALL' ||
    priorityFilter !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    (clientFilter.isMspSession && assignmentFilter !== 'ALL'),
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-text-primary text-2xl font-bold tracking-tight">
          Tickets
        </h1>
        <p className="text-text-secondary text-sm">
          Mesa de ayuda, incidentes, seguimiento y notas internas MSP.
        </p>
      </header>

      <TicketsToolbar
        isMspSession={clientFilter.isMspSession}
        isMspAdmin={clientFilter.isMspAdmin}
        isMspTechnician={clientFilter.isMspTechnician}
        selectedOrganization={clientFilter.selectedOrganization}
        selectedOrganizationId={clientFilter.selectedOrganizationId}
        isResolvingOrganization={clientFilter.isLoading}
        technicianClientOptions={clientFilter.technicianClientOptions}
        onOrganizationSelect={handleOrganizationSelect}
        onTechnicianOrganizationChange={handleTechnicianOrganizationChange}
        onClearOrganization={handleClearOrganization}
        search={search}
        onSearchChange={handleSearchChange}
        status={statusFilter}
        onStatusChange={handleStatusChange}
        priority={priorityFilter}
        onPriorityChange={handlePriorityChange}
        category={categoryFilter}
        onCategoryChange={handleCategoryChange}
        assignment={assignmentFilter}
        onAssignmentChange={handleAssignmentChange}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        canCreate={canCreate}
        onCreateClick={() => setCreateOpen(true)}
      />

      {clientFilter.isError && (
        <Alert variant="destructive">
          <AlertCircleIcon className="size-4" />
          <AlertTitle>No pudimos verificar la empresa cliente</AlertTitle>
          <AlertDescription className="mt-2 flex items-center justify-between gap-3">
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

      {isTargetClientSuspended && (
        <Alert>
          <AlertTriangleIcon className="size-4" />
          <AlertTitle>Organización suspendida</AlertTitle>
          <AlertDescription>
            La empresa cliente se encuentra suspendida. Podés consultar sus
            tickets y comentarios históricos, pero las modificaciones están
            deshabilitadas.
          </AlertDescription>
        </Alert>
      )}

      <TicketsTable
        items={ticketsQuery.data?.items ?? []}
        meta={ticketsQuery.data?.meta}
        page={page}
        isMspSession={clientFilter.isMspSession}
        hasActiveFilters={hasActiveFilters}
        isLoading={clientFilter.isLoading || ticketsQuery.isLoading}
        isError={ticketsQuery.isError}
        error={ticketsQuery.error}
        onRetry={() => void ticketsQuery.refetch()}
        onPageChange={handlePageChange}
        onResetToFirstPage={() => handlePageChange(1)}
        onViewDetail={(ticket) => {
          setInitialClientAction(null);
          setDetailTicketId(ticket.id);
        }}
        onEdit={(ticket) => setEditingTicket(ticket)}
        onDelete={(ticket) => setDeletingTicket(ticket)}
        onClientConfirmClose={(ticket) => {
          setInitialClientAction('close');
          setDetailTicketId(ticket.id);
        }}
        onClientReopen={(ticket) => {
          setInitialClientAction('reopen');
          setDetailTicketId(ticket.id);
        }}
      />

      <TicketDetailSheet
        ticketId={detailTicketId}
        open={detailTicketId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDetailTicketId(null);
            setInitialClientAction(null);
          }
        }}
        onEdit={(ticket) => setEditingTicket(ticket)}
        onDelete={(ticket) => setDeletingTicket(ticket)}
        initialClientAction={initialClientAction}
        onClearInitialClientAction={() => setInitialClientAction(null)}
      />

      <TicketCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        isMspSession={clientFilter.isMspSession}
        isMspAdmin={clientFilter.isMspAdmin}
        isMspTechnician={clientFilter.isMspTechnician}
        initialOrganization={clientFilter.selectedOrganization}
        technicianClientOptions={clientFilter.technicianClientOptions}
        onCreated={(created) => setDetailTicketId(created.id)}
      />

      <TicketEditDialog
        open={editingTicket !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditingTicket(null);
          }
        }}
        ticket={editingTicket}
      />

      <TicketDeleteDialog
        open={deletingTicket !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeletingTicket(null);
          }
        }}
        ticket={deletingTicket}
        onDeleted={(deletedId) => {
          if (detailTicketId === deletedId) {
            setDetailTicketId(null);
          }
        }}
      />
    </div>
  );
}
