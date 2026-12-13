import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { AlertCircleIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { TicketResponse } from '@/api/generated';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { useAuthStore } from '@/stores/auth.store';
import {
  useTicketAssetOptions,
  useTicketUserOptions,
  useUpdateTicket,
} from '../hooks/use-tickets';
import {
  formatTicketCategory,
  formatTicketPriority,
  formatTicketStatus,
} from '../lib/ticket-formatters';
import {
  buildUpdateTicketPayload,
  editTicketFormSchema,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type EditTicketFormOutput,
  type EditTicketFormValues,
} from '../schemas/ticket-schema';

export interface TicketEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ticket: TicketResponse | null;
  onUpdated?: (ticket: TicketResponse) => void;
}

export function TicketEditDialog({
  open,
  onOpenChange,
  ticket,
  onUpdated,
}: TicketEditDialogProps) {
  if (!open || !ticket) {
    return null;
  }

  return (
    <TicketEditDialogContent
      key={ticket.id}
      onOpenChange={onOpenChange}
      ticket={ticket}
      onUpdated={onUpdated}
    />
  );
}

function TicketEditDialogContent({
  onOpenChange,
  ticket,
  onUpdated,
}: Omit<TicketEditDialogProps, 'open'> & {
  ticket: TicketResponse;
}) {
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);
  const updateMutation = useUpdateTicket();

  const isMspAdmin = activeOrganization?.role === 'MSP_ADMIN';
  const isMspTechnician = activeOrganization?.role === 'MSP_TECHNICIAN';
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<EditTicketFormValues, unknown, EditTicketFormOutput>({
    resolver: zodResolver(editTicketFormSchema),
    defaultValues: {
      title: ticket.title,
      description: ticket.description,
      category: ticket.category,
      priority: ticket.priority,
      status: ticket.status,
      assignedToId: ticket.assignedToId ?? '',
      assetId: ticket.assetId ?? '',
    },
  });

  const mspTechniciansQuery = useTicketUserOptions(
    { organizationId: activeOrganization?.id ?? null, page: 1 },
    isMspAdmin && Boolean(activeOrganization?.id),
  );

  const assetsQuery = useTicketAssetOptions(
    { organizationId: ticket.organizationId, page: 1 },
    true,
  );

  const technicianOptions = mspTechniciansQuery.data?.items ?? [];
  const hasCurrentAssigneeInList =
    !ticket.assignedTo ||
    technicianOptions.some((member) => member.id === ticket.assignedTo?.id);

  const assetOptions = assetsQuery.data?.items ?? [];
  const hasCurrentAssetInList =
    !ticket.asset ||
    assetOptions.some((asset) => asset.id === ticket.asset?.id);

  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null);

    const payload = buildUpdateTicketPayload(ticket, values);
    if (Object.keys(payload).length === 0) {
      toast.info('No hay cambios para guardar.');
      onOpenChange(false);
      return;
    }

    try {
      const updated = await updateMutation.mutateAsync({
        id: ticket.id,
        payload,
      });
      toast.success(`Ticket ${updated.code} actualizado correctamente.`);
      onOpenChange(false);
      onUpdated?.(updated);
    } catch (error) {
      setSubmitError(formatApiErrorMessage(error));
    }
  });

  return (
    <Dialog open={true} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Editar ticket {ticket.code}</DialogTitle>
          <DialogDescription>
            Actualizá los datos operativos, el estado o la asignación del
            ticket en {ticket.organization.name}.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4">
          {submitError && (
            <Alert variant="destructive">
              <AlertCircleIcon className="size-4" />
              <AlertDescription>{submitError}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="edit-ticket-title">Título *</Label>
            <Input
              id="edit-ticket-title"
              {...register('title')}
              disabled={updateMutation.isPending}
            />
            {errors.title && (
              <p className="text-destructive text-xs">{errors.title.message}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="edit-ticket-status">Estado *</Label>
              <select
                id="edit-ticket-status"
                {...register('status')}
                disabled={updateMutation.isPending}
                className="border-input bg-bg-surface text-text-primary focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
              >
                {TICKET_STATUSES.map((item) => (
                  <option key={item} value={item}>
                    {formatTicketStatus(item)}
                  </option>
                ))}
              </select>
              {errors.status && (
                <p className="text-destructive text-xs">
                  {errors.status.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-ticket-priority">Prioridad *</Label>
              <select
                id="edit-ticket-priority"
                {...register('priority')}
                disabled={updateMutation.isPending}
                className="border-input bg-bg-surface text-text-primary focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
              >
                {TICKET_PRIORITIES.map((item) => (
                  <option key={item} value={item}>
                    {formatTicketPriority(item)}
                  </option>
                ))}
              </select>
              {errors.priority && (
                <p className="text-destructive text-xs">
                  {errors.priority.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-ticket-category">Categoría *</Label>
              <select
                id="edit-ticket-category"
                {...register('category')}
                disabled={updateMutation.isPending}
                className="border-input bg-bg-surface text-text-primary focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
              >
                {TICKET_CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {formatTicketCategory(item)}
                  </option>
                ))}
              </select>
              {errors.category && (
                <p className="text-destructive text-xs">
                  {errors.category.message}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-ticket-description">Descripción *</Label>
            <textarea
              id="edit-ticket-description"
              rows={4}
              {...register('description')}
              disabled={updateMutation.isPending}
              className="border-input bg-bg-surface text-text-primary placeholder:text-text-secondary focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-md border px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
            />
            {errors.description && (
              <p className="text-destructive text-xs">
                {errors.description.message}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {isMspAdmin && (
              <div className="space-y-1.5">
                <Label htmlFor="edit-ticket-assignee">Técnico asignado</Label>
                <select
                  id="edit-ticket-assignee"
                  {...register('assignedToId')}
                  disabled={
                    updateMutation.isPending || mspTechniciansQuery.isLoading
                  }
                  className="border-input bg-bg-surface text-text-primary focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
                >
                  <option value="">Sin asignar</option>
                  {!hasCurrentAssigneeInList && ticket.assignedTo && (
                    <option value={ticket.assignedTo.id}>
                      {ticket.assignedTo.fullName}
                    </option>
                  )}
                  {technicianOptions.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.fullName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {isMspTechnician && (
              <div className="space-y-1.5">
                <Label htmlFor="edit-ticket-assignee-tech">Asignación</Label>
                <select
                  id="edit-ticket-assignee-tech"
                  {...register('assignedToId')}
                  disabled={updateMutation.isPending}
                  className="border-input bg-bg-surface text-text-primary focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
                >
                  <option value="">Sin asignar</option>
                  {ticket.assignedTo &&
                    ticket.assignedTo.id !== user?.id && (
                      <option value={ticket.assignedTo.id}>
                        {ticket.assignedTo.fullName}
                      </option>
                    )}
                  {user && <option value={user.id}>Asignarme a mí</option>}
                </select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="edit-ticket-asset">Activo vinculado</Label>
              <select
                id="edit-ticket-asset"
                {...register('assetId')}
                disabled={updateMutation.isPending || assetsQuery.isLoading}
                className="border-input bg-bg-surface text-text-primary focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
              >
                <option value="">Sin activo vinculado</option>
                {!hasCurrentAssetInList && ticket.asset && (
                  <option value={ticket.asset.id}>
                    {ticket.asset.name}
                    {ticket.asset.assetTag ? ` (${ticket.asset.assetTag})` : ''}
                  </option>
                )}
                {assetOptions.map((asset) => (
                  <option key={asset.id} value={asset.id}>
                    {asset.name}
                    {asset.assetTag ? ` (${asset.assetTag})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={updateMutation.isPending}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Guardando...' : 'Guardar cambios'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
