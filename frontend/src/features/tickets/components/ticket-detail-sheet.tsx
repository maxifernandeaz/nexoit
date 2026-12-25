import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircle2Icon,
  LockIcon,
  MessageSquareIcon,
  PencilIcon,
  RotateCcwIcon,
  SendIcon,
  Trash2Icon,
} from 'lucide-react';
import { toast } from 'sonner';
import type { TicketResponse } from '@/api/generated';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import {
  buildPermissionContext,
  canAddInternalNoteOnTicket,
  canCommentOnTicket,
  canDeleteTicket,
  canEditTicket,
  canTransitionTicketAsClient,
  canViewTicket,
} from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import {
  useAddTicketComment,
  useTicketComments,
} from '../hooks/use-ticket-comments';
import { useTicketDetail, useUpdateTicket } from '../hooks/use-tickets';
import {
  formatTicketCategory,
  formatTicketDateTime,
  formatTicketPriority,
  formatTicketStatus,
  ticketPriorityBadgeVariant,
  ticketStatusBadgeVariant,
} from '../lib/ticket-formatters';
import {
  createTicketCommentSchema,
  type CreateTicketCommentFormOutput,
} from '../schemas/ticket-schema';

export interface TicketDetailSheetProps {
  ticketId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (ticket: TicketResponse) => void;
  onDelete: (ticket: TicketResponse) => void;
  initialClientAction?: 'close' | 'reopen' | null;
  onClearInitialClientAction?: () => void;
}

export function TicketDetailSheet({
  ticketId,
  open,
  onOpenChange,
  onEdit,
  onDelete,
  initialClientAction = null,
  onClearInitialClientAction,
}: TicketDetailSheetProps) {
  const authStatus = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const sessionCtx = buildPermissionContext({
    status: authStatus,
    user,
    activeOrganization,
  });
  const currentUserId = user?.id ?? null;

  const detailQuery = useTicketDetail(open ? ticketId : null);
  const ticket = detailQuery.data;
  const allowView = ticket
    ? canViewTicket(sessionCtx, ticket, currentUserId)
    : false;

  const commentsQuery = useTicketComments(
    open && (!ticket || allowView) ? ticketId : null,
  );
  const addCommentMutation = useAddTicketComment();
  const updateTicketMutation = useUpdateTicket();

  const [pendingClientAction, setPendingClientAction] = useState<
    'close' | 'reopen' | null
  >(null);

  const activeClientAction = open
    ? (pendingClientAction ?? initialClientAction)
    : null;

  const closeClientActionDialog = () => {
    setPendingClientAction(null);
    onClearInitialClientAction?.();
  };

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateTicketCommentFormOutput>({
    resolver: zodResolver(createTicketCommentSchema),
    defaultValues: {
      body: '',
      isInternal: false,
    },
  });

  useEffect(() => {
    reset({ body: '', isInternal: false });
  }, [ticketId, reset]);

  const allowEdit =
    ticket && allowView
      ? canEditTicket(sessionCtx, ticket, currentUserId)
      : false;
  const allowDelete =
    ticket && allowView
      ? canDeleteTicket(sessionCtx, ticket, currentUserId)
      : false;
  const allowComment =
    ticket && allowView
      ? canCommentOnTicket(sessionCtx, ticket, currentUserId)
      : false;
  const allowInternalNote =
    ticket && allowView
      ? canAddInternalNoteOnTicket(sessionCtx, ticket, currentUserId)
      : false;
  const allowClientTransition =
    ticket && allowView
      ? canTransitionTicketAsClient(sessionCtx, ticket, currentUserId)
      : false;

  const comments =
    commentsQuery.data?.pages.flatMap((page) => page.items) ?? [];

  const handleAddComment = handleSubmit(async (values) => {
    if (!ticket) {
      return;
    }

    try {
      await addCommentMutation.mutateAsync({
        ticketId: ticket.id,
        payload: {
          body: values.body,
          isInternal: allowInternalNote ? values.isInternal : false,
        },
      });
      reset({ body: '', isInternal: false });
      toast.success(
        values.isInternal && allowInternalNote
          ? 'Nota interna agregada.'
          : 'Comentario agregado.',
      );
    } catch (err) {
      toast.error(formatApiErrorMessage(err));
    }
  });

  const handleConfirmClientTransition = async () => {
    if (!ticket || !activeClientAction) {
      return;
    }

    const nextStatus = activeClientAction === 'close' ? 'CLOSED' : 'OPEN';
    try {
      await updateTicketMutation.mutateAsync({
        id: ticket.id,
        payload: { status: nextStatus },
      });
      toast.success(
        nextStatus === 'CLOSED'
          ? 'El cierre del ticket fue confirmado.'
          : 'El ticket fue reabierto.',
      );
      closeClientActionDialog();
    } catch (err) {
      toast.error(formatApiErrorMessage(err));
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle>
              {ticket && allowView
                ? `${ticket.code} — ${ticket.title}`
                : ticket && !allowView
                  ? 'Acceso denegado'
                  : 'Detalle del ticket'}
            </SheetTitle>
            <SheetDescription>
              Información operativa, activo vinculado e historial de
              comentarios.
            </SheetDescription>
          </SheetHeader>

          <div className="mt-4 space-y-5 px-4 pb-6">
            {detailQuery.isLoading && (
              <div
                aria-label="Cargando detalle del ticket"
                className="space-y-3"
              >
                <Skeleton className="h-6 w-40" />
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-32 w-full" />
              </div>
            )}

            {detailQuery.isError && (
              <Alert variant="destructive">
                <AlertCircleIcon className="size-4" />
                <AlertTitle>No pudimos cargar el ticket</AlertTitle>
                <AlertDescription className="mt-2 flex items-center justify-between gap-3">
                  <span>{formatApiErrorMessage(detailQuery.error)}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void detailQuery.refetch()}
                  >
                    Reintentar
                  </Button>
                </AlertDescription>
              </Alert>
            )}

            {ticket && !allowView && (
              <Alert variant="destructive">
                <AlertCircleIcon className="size-4" />
                <AlertTitle>Acceso denegado</AlertTitle>
                <AlertDescription>
                  No tenés permisos para visualizar este ticket.
                </AlertDescription>
              </Alert>
            )}

            {ticket && allowView && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={ticketStatusBadgeVariant(ticket.status)}>
                    {formatTicketStatus(ticket.status)}
                  </Badge>
                  <Badge variant={ticketPriorityBadgeVariant(ticket.priority)}>
                    Prioridad: {formatTicketPriority(ticket.priority)}
                  </Badge>
                  <Badge variant="outline">
                    {formatTicketCategory(ticket.category)}
                  </Badge>
                  <Badge variant="outline">{ticket.organization.name}</Badge>
                </div>

                {ticket.organization.status === 'SUSPENDED' && (
                  <Alert>
                    <AlertTriangleIcon className="size-4" />
                    <AlertTitle>Organización suspendida</AlertTitle>
                    <AlertDescription>
                      La empresa cliente está suspendida. Este ticket está en
                      modo de solo lectura.
                    </AlertDescription>
                  </Alert>
                )}

                {ticket.status === 'CLOSED' && (
                  <Alert>
                    <LockIcon className="size-4" />
                    <AlertTitle>Ticket cerrado</AlertTitle>
                    <AlertDescription>
                      El estado Cerrado es definitivo y no admite ediciones ni
                      nuevos comentarios.
                    </AlertDescription>
                  </Alert>
                )}

                {(allowEdit || allowDelete || allowClientTransition) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {allowEdit && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onEdit(ticket)}
                      >
                        <PencilIcon className="size-4" />
                        Editar ticket
                      </Button>
                    )}

                    {allowClientTransition && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setPendingClientAction('close')}
                        >
                          <CheckCircle2Icon className="size-4" />
                          Confirmar cierre
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setPendingClientAction('reopen')}
                        >
                          <RotateCcwIcon className="size-4" />
                          Reabrir ticket
                        </Button>
                      </>
                    )}

                    {allowDelete && (
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={() => onDelete(ticket)}
                      >
                        <Trash2Icon className="size-4" />
                        Eliminar
                      </Button>
                    )}
                  </div>
                )}

                <div className="border-border bg-bg-surface grid grid-cols-1 gap-3 rounded-lg border p-4 text-sm sm:grid-cols-2">
                  <div>
                    <p className="text-text-secondary text-xs">Solicitante</p>
                    <p className="text-text-primary font-medium">
                      {ticket.requester ? ticket.requester.fullName : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-text-secondary text-xs">
                      Técnico asignado
                    </p>
                    <p className="text-text-primary font-medium">
                      {ticket.assignedTo
                        ? ticket.assignedTo.fullName
                        : 'Sin asignar'}
                    </p>
                  </div>
                  <div>
                    <p className="text-text-secondary text-xs">Creado por</p>
                    <p className="text-text-primary font-medium">
                      {ticket.createdBy.fullName}
                    </p>
                  </div>
                  <div>
                    <p className="text-text-secondary text-xs">
                      Activo vinculado
                    </p>
                    <p className="text-text-primary font-medium">
                      {ticket.asset
                        ? `${ticket.asset.name}${
                            ticket.asset.assetTag
                              ? ` (${ticket.asset.assetTag})`
                              : ''
                          }`
                        : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-text-secondary text-xs">Creado</p>
                    <p className="text-text-primary">
                      {formatTicketDateTime(ticket.createdAt)}
                    </p>
                  </div>
                  <div>
                    <p className="text-text-secondary text-xs">Actualizado</p>
                    <p className="text-text-primary">
                      {formatTicketDateTime(ticket.updatedAt)}
                    </p>
                  </div>
                  {ticket.resolvedAt && (
                    <div>
                      <p className="text-text-secondary text-xs">Resuelto</p>
                      <p className="text-text-primary">
                        {formatTicketDateTime(ticket.resolvedAt)}
                      </p>
                    </div>
                  )}
                  {ticket.closedAt && (
                    <div>
                      <p className="text-text-secondary text-xs">Cerrado</p>
                      <p className="text-text-primary">
                        {formatTicketDateTime(ticket.closedAt)}
                      </p>
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-text-primary mb-1.5 text-sm font-semibold">
                    Descripción
                  </h3>
                  <div className="border-border bg-bg-surface text-text-primary rounded-lg border p-3 text-sm whitespace-pre-wrap">
                    {ticket.description}
                  </div>
                </div>

                <Separator />

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-text-primary flex items-center gap-2 text-sm font-semibold">
                      <MessageSquareIcon className="size-4" />
                      Comentarios (
                      {commentsQuery.data?.pages[0]?.meta.total ??
                        comments.length}
                      )
                    </h3>
                  </div>

                  {commentsQuery.isLoading && (
                    <div className="space-y-2">
                      <Skeleton className="h-16 w-full" />
                      <Skeleton className="h-16 w-full" />
                    </div>
                  )}

                  {commentsQuery.isError && (
                    <Alert variant="destructive">
                      <AlertCircleIcon className="size-4" />
                      <AlertTitle>No pudimos cargar los comentarios</AlertTitle>
                      <AlertDescription className="mt-2 flex items-center justify-between gap-3">
                        <span>
                          {formatApiErrorMessage(commentsQuery.error)}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void commentsQuery.refetch()}
                        >
                          Reintentar
                        </Button>
                      </AlertDescription>
                    </Alert>
                  )}

                  {!commentsQuery.isLoading &&
                    !commentsQuery.isError &&
                    comments.length === 0 && (
                      <p className="text-text-secondary text-sm">
                        Todavía no hay comentarios en este ticket.
                      </p>
                    )}

                  {comments.length > 0 && (
                    <div className="space-y-2.5">
                      {comments.map((comment) => (
                        <div
                          key={comment.id}
                          className={
                            comment.isInternal
                              ? 'border-status-warning-border bg-status-warning-bg/40 rounded-lg border p-3'
                              : 'border-border bg-bg-surface rounded-lg border p-3'
                          }
                        >
                          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-text-primary text-xs font-semibold">
                                {comment.author.fullName}
                              </span>
                              {comment.isInternal && (
                                <Badge variant="warning">Nota interna</Badge>
                              )}
                            </div>
                            <span className="text-text-secondary text-xs">
                              {formatTicketDateTime(comment.createdAt)}
                            </span>
                          </div>
                          <p className="text-text-primary text-sm whitespace-pre-wrap">
                            {comment.body}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {commentsQuery.hasNextPage && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={commentsQuery.isFetchingNextPage}
                      onClick={() => void commentsQuery.fetchNextPage()}
                    >
                      {commentsQuery.isFetchingNextPage
                        ? 'Cargando...'
                        : 'Cargar más comentarios'}
                    </Button>
                  )}

                  {allowComment && (
                    <form
                      onSubmit={handleAddComment}
                      className="border-border bg-bg-surface space-y-3 rounded-lg border p-3"
                    >
                      <div>
                        <Label
                          htmlFor="ticket-comment-body"
                          className="mb-1.5 block"
                        >
                          Agregar comentario
                        </Label>
                        <textarea
                          id="ticket-comment-body"
                          rows={3}
                          {...register('body')}
                          placeholder="Escribí una respuesta o actualización..."
                          className="border-input bg-bg-surface text-text-primary placeholder:text-text-secondary focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-md border px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
                        />
                        {errors.body && (
                          <p className="text-destructive mt-1 text-xs">
                            {errors.body.message}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        {allowInternalNote ? (
                          <label className="text-text-primary flex cursor-pointer items-center gap-2 text-xs font-medium">
                            <input
                              type="checkbox"
                              {...register('isInternal')}
                              className="border-input size-4 rounded"
                            />
                            Nota interna (solo visible para el MSP)
                          </label>
                        ) : (
                          <span />
                        )}

                        <Button
                          type="submit"
                          size="sm"
                          disabled={addCommentMutation.isPending}
                        >
                          <SendIcon className="size-4" />
                          {addCommentMutation.isPending
                            ? 'Enviando...'
                            : 'Enviar comentario'}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <Dialog
        open={activeClientAction !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            closeClientActionDialog();
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {activeClientAction === 'close'
                ? 'Confirmar cierre del ticket'
                : 'Reabrir ticket'}
            </DialogTitle>
            <DialogDescription>
              {activeClientAction === 'close'
                ? `Al confirmar el cierre de ${ticket?.code ?? 'este ticket'}, pasará a estado Cerrado de forma definitiva y no podrá modificarse.`
                : `Al reabrir ${ticket?.code ?? 'este ticket'}, volverá al estado Abierto para que el equipo de soporte continúe trabajando.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={closeClientActionDialog}
              disabled={updateTicketMutation.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => void handleConfirmClientTransition()}
              disabled={updateTicketMutation.isPending}
            >
              {updateTicketMutation.isPending
                ? 'Procesando...'
                : activeClientAction === 'close'
                  ? 'Confirmar cierre'
                  : 'Reabrir ticket'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
