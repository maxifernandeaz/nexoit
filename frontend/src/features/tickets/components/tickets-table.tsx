import {
  AlertCircleIcon,
  CheckCircle2Icon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  MoreHorizontalIcon,
  PencilIcon,
  RotateCcwIcon,
  TicketIcon,
  Trash2Icon,
} from 'lucide-react';
import type { TicketListMeta, TicketResponse } from '@/api/generated';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
import { formatApiErrorMessage } from '@/lib/format-api-error';
import {
  buildPermissionContext,
  canDeleteTicket,
  canEditTicket,
  canTransitionTicketAsClient,
  canViewTicket,
} from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import {
  formatTicketCategory,
  formatTicketDate,
  formatTicketPriority,
  formatTicketStatus,
  ticketPriorityBadgeVariant,
  ticketStatusBadgeVariant,
} from '../lib/ticket-formatters';

export interface TicketsTableProps {
  items: TicketResponse[];
  meta: TicketListMeta | undefined;
  page: number;
  isMspSession: boolean;
  hasActiveFilters: boolean;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  onPageChange: (nextPage: number) => void;
  onResetToFirstPage: () => void;
  onViewDetail: (ticket: TicketResponse) => void;
  onEdit: (ticket: TicketResponse) => void;
  onDelete: (ticket: TicketResponse) => void;
  onClientConfirmClose: (ticket: TicketResponse) => void;
  onClientReopen: (ticket: TicketResponse) => void;
}

export function TicketsTable({
  items,
  meta,
  page,
  isMspSession,
  hasActiveFilters,
  isLoading,
  isError,
  error,
  onRetry,
  onPageChange,
  onResetToFirstPage,
  onViewDetail,
  onEdit,
  onDelete,
  onClientConfirmClose,
  onClientReopen,
}: TicketsTableProps) {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const sessionCtx = buildPermissionContext({
    status,
    user,
    activeOrganization,
  });
  const currentUserId = user?.id ?? null;

  if (isLoading) {
    return (
      <div
        aria-label="Cargando tickets"
        className="border-border bg-bg-surface space-y-3 rounded-lg border p-4 shadow-xs"
      >
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="flex items-center justify-between gap-4">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-5 w-52" />
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-5 w-28" />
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
        <AlertTitle>No pudimos cargar los tickets</AlertTitle>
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
        <TicketIcon
          aria-hidden="true"
          className="text-text-secondary mb-3 size-10"
        />
        <h2 className="text-text-primary text-base font-semibold">
          Página fuera de rango
        </h2>
        <p className="text-text-secondary mt-1 max-w-md text-sm">
          La página {page} no tiene resultados. Hay {meta.totalPages}{' '}
          {meta.totalPages === 1 ? 'página disponible' : 'páginas disponibles'}.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-4"
          onClick={onResetToFirstPage}
        >
          Volver a la página 1
        </Button>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="border-border bg-bg-surface flex flex-col items-center justify-center rounded-lg border px-6 py-12 text-center shadow-xs">
        <TicketIcon
          aria-hidden="true"
          className="text-text-secondary mb-3 size-10"
        />
        <h2 className="text-text-primary text-base font-semibold">
          {hasActiveFilters
            ? 'No encontramos tickets con esos filtros'
            : 'Todavía no hay tickets registrados'}
        </h2>
        <p className="text-text-secondary mt-1 max-w-md text-sm">
          {hasActiveFilters
            ? 'Probá limpiando los filtros o ajustando el texto de búsqueda.'
            : 'Cuando se creen solicitudes de soporte aparecerán listadas aquí.'}
        </p>
      </div>
    );
  }

  const total = meta?.total ?? items.length;
  const totalPages = meta?.totalPages ?? 1;
  const limit = meta?.limit ?? 20;
  const from = (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);

  return (
    <div className="border-border bg-bg-surface overflow-hidden rounded-lg border shadow-xs">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Código</TableHead>
              <TableHead>Título</TableHead>
              {isMspSession && <TableHead>Cliente</TableHead>}
              <TableHead>Estado</TableHead>
              <TableHead>Prioridad</TableHead>
              <TableHead>Categoría</TableHead>
              <TableHead>Asignado a</TableHead>
              <TableHead>Creado</TableHead>
              <TableHead className="text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((ticket) => {
              const allowView = canViewTicket(sessionCtx, ticket, currentUserId);
              const allowEdit = canEditTicket(sessionCtx, ticket, currentUserId);
              const allowDelete = canDeleteTicket(
                sessionCtx,
                ticket,
                currentUserId,
              );
              const allowClientTransition = canTransitionTicketAsClient(
                sessionCtx,
                ticket,
                currentUserId,
              );
              const hasAnyRowAction =
                allowView || allowEdit || allowClientTransition || allowDelete;

              return (
                <TableRow key={ticket.id}>
                  <TableCell className="font-mono text-xs font-semibold whitespace-nowrap">
                    {ticket.code}
                  </TableCell>
                  <TableCell className="max-w-xs">
                    {allowView ? (
                      <button
                        type="button"
                        onClick={() => onViewDetail(ticket)}
                        className="text-text-primary hover:text-primary line-clamp-2 text-left text-sm font-medium transition-colors hover:underline"
                      >
                        {ticket.title}
                      </button>
                    ) : (
                      <span className="text-text-primary line-clamp-2 text-sm font-medium">
                        {ticket.title}
                      </span>
                    )}
                  </TableCell>
                  {isMspSession && (
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="text-text-primary text-sm">
                          {ticket.organization.name}
                        </span>
                        {ticket.organization.status === 'SUSPENDED' && (
                          <Badge variant="warning">Suspendida</Badge>
                        )}
                      </div>
                    </TableCell>
                  )}
                  <TableCell className="whitespace-nowrap">
                    <Badge variant={ticketStatusBadgeVariant(ticket.status)}>
                      {formatTicketStatus(ticket.status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Badge variant={ticketPriorityBadgeVariant(ticket.priority)}>
                      {formatTicketPriority(ticket.priority)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-text-secondary text-sm whitespace-nowrap">
                    {formatTicketCategory(ticket.category)}
                  </TableCell>
                  <TableCell className="text-text-secondary text-sm whitespace-nowrap">
                    {ticket.assignedTo ? ticket.assignedTo.fullName : 'Sin asignar'}
                  </TableCell>
                  <TableCell className="text-text-secondary text-sm whitespace-nowrap">
                    {formatTicketDate(ticket.createdAt)}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={!hasAnyRowAction}
                          aria-label={`Acciones para ${ticket.code}`}
                        >
                          <MoreHorizontalIcon className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {allowView && (
                          <DropdownMenuItem
                            onSelect={() => onViewDetail(ticket)}
                          >
                            <EyeIcon className="size-4" />
                            Ver detalle
                          </DropdownMenuItem>
                        )}

                        {allowEdit && (
                          <DropdownMenuItem onSelect={() => onEdit(ticket)}>
                            <PencilIcon className="size-4" />
                            Editar
                          </DropdownMenuItem>
                        )}

                        {allowClientTransition && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onSelect={() => onClientConfirmClose(ticket)}
                            >
                              <CheckCircle2Icon className="size-4" />
                              Confirmar cierre
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onSelect={() => onClientReopen(ticket)}
                            >
                              <RotateCcwIcon className="size-4" />
                              Reabrir ticket
                            </DropdownMenuItem>
                          </>
                        )}

                        {allowDelete && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              onSelect={() => onDelete(ticket)}
                            >
                              <Trash2Icon className="size-4" />
                              Eliminar
                            </DropdownMenuItem>
                          </>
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

      {totalPages > 1 && (
        <div className="border-border flex flex-col items-center justify-between gap-3 border-t px-4 py-3 sm:flex-row">
          <p className="text-text-secondary text-xs">
            Mostrando {from}–{to} de {total} tickets
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
            >
              <ChevronLeftIcon className="size-4" />
              Anterior
            </Button>
            <span className="text-text-secondary text-xs">
              Página {page} de {totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
            >
              Siguiente
              <ChevronRightIcon className="size-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
