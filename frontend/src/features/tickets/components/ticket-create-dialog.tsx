import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { AlertCircleIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { OrganizationOption, TicketResponse } from '@/api/generated';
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
import { TargetOrganizationSelector } from '@/features/organizations/components/target-organization-selector';
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { useAuthStore } from '@/stores/auth.store';
import {
  useCreateTicket,
  useTicketAssetOptions,
  useTicketUserOptions,
} from '../hooks/use-tickets';
import type { TicketsTargetOrganization } from '../hooks/use-tickets-client-filter';
import {
  formatTicketCategory,
  formatTicketPriority,
} from '../lib/ticket-formatters';
import {
  createTicketFormSchema,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  type CreateTicketFormOutput,
  type CreateTicketFormValues,
} from '../schemas/ticket-schema';

export interface TicketCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isMspSession: boolean;
  isMspAdmin: boolean;
  isMspTechnician: boolean;
  initialOrganization: TicketsTargetOrganization | null;
  technicianClientOptions: OrganizationOption[];
  onCreated?: (ticket: TicketResponse) => void;
}

export function TicketCreateDialog({
  open,
  onOpenChange,
  isMspSession,
  isMspAdmin,
  isMspTechnician,
  initialOrganization,
  technicianClientOptions,
  onCreated,
}: TicketCreateDialogProps) {
  if (!open) {
    return null;
  }

  return (
    <TicketCreateDialogContent
      onOpenChange={onOpenChange}
      isMspSession={isMspSession}
      isMspAdmin={isMspAdmin}
      isMspTechnician={isMspTechnician}
      initialOrganization={initialOrganization}
      technicianClientOptions={technicianClientOptions}
      onCreated={onCreated}
    />
  );
}

function TicketCreateDialogContent({
  onOpenChange,
  isMspSession,
  isMspAdmin,
  isMspTechnician,
  initialOrganization,
  technicianClientOptions,
  onCreated,
}: Omit<TicketCreateDialogProps, 'open'>) {
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);
  const createMutation = useCreateTicket();

  const initialClientOrg: TicketsTargetOrganization | null =
    isMspSession &&
    initialOrganization &&
    initialOrganization.type === 'CLIENT' &&
    initialOrganization.status !== 'SUSPENDED'
      ? initialOrganization
      : null;

  const [selectedClientOrg, setSelectedClientOrg] =
    useState<TicketsTargetOrganization | null>(initialClientOrg);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const effectiveClientOrgId = isMspSession
    ? (selectedClientOrg?.id ?? null)
    : (activeOrganization?.id ?? null);

  const isSelectedClientSuspended = selectedClientOrg?.status === 'SUSPENDED';

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<CreateTicketFormValues, unknown, CreateTicketFormOutput>({
    resolver: zodResolver(createTicketFormSchema),
    defaultValues: {
      organizationId: initialClientOrg?.id ?? '',
      title: '',
      description: '',
      category: 'HARDWARE',
      priority: 'MEDIUM',
      requesterId: '',
      assignedToId: '',
      assetId: '',
    },
  });

  const assetsQuery = useTicketAssetOptions(
    { organizationId: effectiveClientOrgId, page: 1 },
    Boolean(effectiveClientOrgId),
  );

  // Solo MSP_ADMIN puede consultar GET /api/users.
  const mspTechniciansQuery = useTicketUserOptions(
    { organizationId: activeOrganization?.id ?? null, page: 1 },
    isMspAdmin && Boolean(activeOrganization?.id),
  );

  const clientRequestersQuery = useTicketUserOptions(
    { organizationId: effectiveClientOrgId, page: 1 },
    isMspAdmin && Boolean(effectiveClientOrgId),
  );

  const handleSelectAdminClient = (org: TargetOrganizationContext) => {
    setSelectedClientOrg(org);
    setValue('organizationId', org.id, { shouldValidate: true });
    setValue('requesterId', '');
    setValue('assetId', '');
  };

  const handleSelectTechnicianClient = (orgId: string) => {
    const found =
      technicianClientOptions.find((option) => option.id === orgId) ?? null;
    setSelectedClientOrg(
      found
        ? {
            id: found.id,
            name: found.name,
            slug: found.slug,
            type: found.type,
            status: null,
          }
        : null,
    );
    setValue('organizationId', orgId, { shouldValidate: true });
    setValue('assetId', '');
  };

  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null);

    if (isMspSession && !effectiveClientOrgId) {
      setSubmitError(
        'Seleccioná una empresa cliente activa para crear el ticket.',
      );
      return;
    }

    if (isSelectedClientSuspended) {
      setSubmitError(
        'No se pueden crear tickets en una organización suspendida.',
      );
      return;
    }

    try {
      const created = await createMutation.mutateAsync({
        ...(isMspSession && effectiveClientOrgId
          ? { organizationId: effectiveClientOrgId }
          : {}),
        title: values.title,
        description: values.description,
        category: values.category,
        priority: values.priority,
        ...(isMspAdmin && values.requesterId
          ? { requesterId: values.requesterId }
          : {}),
        ...(isMspSession && values.assignedToId
          ? { assignedToId: values.assignedToId }
          : {}),
        ...(values.assetId ? { assetId: values.assetId } : {}),
      });

      toast.success(`Ticket ${created.code} creado correctamente.`);
      onOpenChange(false);
      onCreated?.(created);
    } catch (error) {
      setSubmitError(formatApiErrorMessage(error));
    }
  });

  const currentOrgValue = selectedClientOrg?.id ?? '';

  return (
    <Dialog open={true} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Nuevo ticket de soporte</DialogTitle>
          <DialogDescription>
            Completá los datos del incidente o solicitud. Se creará en estado
            Abierto.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4">
          {submitError && (
            <Alert variant="destructive">
              <AlertCircleIcon className="size-4" />
              <AlertDescription>{submitError}</AlertDescription>
            </Alert>
          )}

          {isMspAdmin && (
            <div className="space-y-1.5">
              <Label>Empresa cliente *</Label>
              <TargetOrganizationSelector
                organization={selectedClientOrg}
                canSelect={true}
                onSelect={handleSelectAdminClient}
                typeFilter="CLIENT"
                emptyLabel="Seleccioná una empresa cliente"
                autoSelectSingle={false}
              />
              {isSelectedClientSuspended && (
                <p className="text-destructive text-xs">
                  La empresa seleccionada está suspendida y no admite nuevos
                  tickets.
                </p>
              )}
              {errors.organizationId && (
                <p className="text-destructive text-xs">
                  {errors.organizationId.message}
                </p>
              )}
            </div>
          )}

          {isMspTechnician && (
            <div className="space-y-1.5">
              <Label htmlFor="create-ticket-client">Empresa cliente *</Label>
              <select
                id="create-ticket-client"
                value={currentOrgValue}
                onChange={(event) =>
                  handleSelectTechnicianClient(event.target.value)
                }
                className="border-input bg-bg-surface text-text-primary focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
              >
                <option value="">Seleccioná una empresa cliente</option>
                {technicianClientOptions.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
              {errors.organizationId && (
                <p className="text-destructive text-xs">
                  {errors.organizationId.message}
                </p>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="create-ticket-title">Título *</Label>
            <Input
              id="create-ticket-title"
              {...register('title')}
              placeholder="Ej.: Sin acceso a VPN corporativa"
              disabled={createMutation.isPending}
            />
            {errors.title && (
              <p className="text-destructive text-xs">{errors.title.message}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="create-ticket-category">Categoría *</Label>
              <select
                id="create-ticket-category"
                {...register('category')}
                disabled={createMutation.isPending}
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

            <div className="space-y-1.5">
              <Label htmlFor="create-ticket-priority">Prioridad *</Label>
              <select
                id="create-ticket-priority"
                {...register('priority')}
                disabled={createMutation.isPending}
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
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="create-ticket-description">Descripción *</Label>
            <textarea
              id="create-ticket-description"
              rows={4}
              {...register('description')}
              placeholder="Describí el detalle del incidente o requerimiento..."
              disabled={createMutation.isPending}
              className="border-input bg-bg-surface text-text-primary placeholder:text-text-secondary focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-md border px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
            />
            {errors.description && (
              <p className="text-destructive text-xs">
                {errors.description.message}
              </p>
            )}
          </div>

          {isMspAdmin && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="create-ticket-requester">
                  Solicitante (opcional)
                </Label>
                <select
                  id="create-ticket-requester"
                  {...register('requesterId')}
                  disabled={
                    createMutation.isPending ||
                    !effectiveClientOrgId ||
                    clientRequestersQuery.isLoading
                  }
                  className="border-input bg-bg-surface text-text-primary focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
                >
                  <option value="">Sin solicitante específico</option>
                  {clientRequestersQuery.data?.items.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.fullName} ({member.email})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="create-ticket-assignee">
                  Técnico asignado (opcional)
                </Label>
                <select
                  id="create-ticket-assignee"
                  {...register('assignedToId')}
                  disabled={
                    createMutation.isPending || mspTechniciansQuery.isLoading
                  }
                  className="border-input bg-bg-surface text-text-primary focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
                >
                  <option value="">Sin asignar</option>
                  {mspTechniciansQuery.data?.items.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {isMspTechnician && (
            <div className="space-y-1.5">
              <Label htmlFor="create-ticket-assignee-tech">
                Asignación (opcional)
              </Label>
              <select
                id="create-ticket-assignee-tech"
                {...register('assignedToId')}
                disabled={createMutation.isPending}
                className="border-input bg-bg-surface text-text-primary focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
              >
                <option value="">Sin asignar</option>
                {user && <option value={user.id}>Asignarme a mí</option>}
              </select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="create-ticket-asset">
              Activo vinculado (opcional)
            </Label>
            <select
              id="create-ticket-asset"
              {...register('assetId')}
              disabled={
                createMutation.isPending ||
                !effectiveClientOrgId ||
                assetsQuery.isLoading
              }
              className="border-input bg-bg-surface text-text-primary focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
            >
              <option value="">Sin activo vinculado</option>
              {assetsQuery.data?.items.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.name}
                  {asset.assetTag ? ` (${asset.assetTag})` : ''}
                </option>
              ))}
            </select>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={createMutation.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={createMutation.isPending || isSelectedClientSuspended}
            >
              {createMutation.isPending ? 'Creando...' : 'Crear ticket'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
