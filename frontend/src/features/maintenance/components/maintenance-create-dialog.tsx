import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { AlertCircleIcon } from 'lucide-react';
import { toast } from 'sonner';
import type {
  MaintenanceTaskResponse,
  OrganizationOption,
} from '@/api/generated';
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
  useCreateMaintenanceTask,
  useMaintenanceAssetOptions,
  useMaintenanceUserOptions,
} from '../hooks/use-maintenance';
import type { MaintenanceTargetOrganization } from '../hooks/use-maintenance-client-filter';
import {
  dateTimeLocalToIsoUtc,
  formatMaintenanceFrequency,
  formatMaintenancePriority,
} from '../lib/maintenance-formatters';
import {
  createMaintenanceTaskFormSchema,
  MAINTENANCE_FREQUENCIES,
  MAINTENANCE_PRIORITIES,
  type CreateMaintenanceTaskFormOutput,
  type CreateMaintenanceTaskFormValues,
} from '../schemas/maintenance-schema';

export interface MaintenanceCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isMspSession: boolean;
  isMspAdmin: boolean;
  isMspTechnician: boolean;
  initialOrganization: MaintenanceTargetOrganization | null;
  technicianClientOptions: OrganizationOption[];
  onCreated?: (task: MaintenanceTaskResponse) => void;
}

export function MaintenanceCreateDialog({
  open,
  onOpenChange,
  isMspSession,
  isMspAdmin,
  isMspTechnician,
  initialOrganization,
  technicianClientOptions,
  onCreated,
}: MaintenanceCreateDialogProps) {
  if (!open) {
    return null;
  }

  return (
    <MaintenanceCreateDialogContent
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

function MaintenanceCreateDialogContent({
  onOpenChange,
  isMspSession,
  isMspAdmin,
  isMspTechnician,
  initialOrganization,
  technicianClientOptions,
  onCreated,
}: Omit<MaintenanceCreateDialogProps, 'open'>) {
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);
  const createMutation = useCreateMaintenanceTask();

  const initialClientOrg: MaintenanceTargetOrganization | null =
    isMspSession &&
    initialOrganization &&
    initialOrganization.type === 'CLIENT' &&
    initialOrganization.status !== 'SUSPENDED'
      ? initialOrganization
      : null;

  const [selectedClientOrg, setSelectedClientOrg] =
    useState<MaintenanceTargetOrganization | null>(initialClientOrg);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const effectiveClientOrgId = isMspSession
    ? (selectedClientOrg?.id ?? null)
    : (activeOrganization?.id ?? null);

  const isSelectedClientSuspended =
    selectedClientOrg?.status === 'SUSPENDED';

  const mspOrgId =
    activeOrganization?.type === 'MSP'
      ? activeOrganization.id
      : (activeOrganization?.mspId ?? null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<
    CreateMaintenanceTaskFormValues,
    unknown,
    CreateMaintenanceTaskFormOutput
  >({
    resolver: zodResolver(createMaintenanceTaskFormSchema),
    defaultValues: {
      organizationId: initialClientOrg?.id ?? '',
      title: '',
      description: '',
      priority: 'MEDIUM',
      frequency: 'NONE',
      scheduledAtLocal: '',
      assignedToId: '',
      assetId: '',
    },
  });

  const assetsQuery = useMaintenanceAssetOptions(
    { organizationId: effectiveClientOrgId, page: 1 },
    Boolean(effectiveClientOrgId) && !isSelectedClientSuspended,
  );

  // Solo MSP_ADMIN puede consultar GET /api/users; MSP_TECHNICIAN recibe 403.
  const technicianOptionsQuery = useMaintenanceUserOptions(
    { organizationId: mspOrgId, page: 1 },
    isMspAdmin && Boolean(mspOrgId),
  );

  const mspTechnicians = (technicianOptionsQuery.data?.items ?? []).filter(
    (member) =>
      member.membership.role === 'MSP_ADMIN' ||
      member.membership.role === 'MSP_TECHNICIAN',
  );

  const handleSelectAdminClient = (org: TargetOrganizationContext) => {
    setSelectedClientOrg(org);
    setValue('organizationId', org.id, { shouldValidate: true });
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
        'Seleccioná una empresa cliente activa para programar la tarea.',
      );
      return;
    }

    if (isSelectedClientSuspended) {
      setSubmitError(
        'No se pueden crear tareas de mantenimiento en una organización suspendida.',
      );
      return;
    }

    const scheduledAt = dateTimeLocalToIsoUtc(values.scheduledAtLocal);
    if (!scheduledAt) {
      setSubmitError('La fecha y hora programada no es válida.');
      return;
    }

    try {
      const created = await createMutation.mutateAsync({
        ...(isMspSession && effectiveClientOrgId
          ? { organizationId: effectiveClientOrgId }
          : {}),
        title: values.title,
        ...(values.description !== null
          ? { description: values.description }
          : {}),
        priority: values.priority,
        frequency: values.frequency,
        scheduledAt,
        ...(values.assignedToId ? { assignedToId: values.assignedToId } : {}),
        ...(values.assetId ? { assetId: values.assetId } : {}),
      });

      toast.success(`Tarea ${created.code} programada correctamente.`);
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
          <DialogTitle>Nueva tarea de mantenimiento</DialogTitle>
          <DialogDescription>
            Programá una tarea preventiva. Se creará en estado Programada.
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
                  La empresa seleccionada está suspendida y no admite nuevas
                  tareas.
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
              <Label htmlFor="maintenance-create-client">
                Empresa cliente *
              </Label>
              <select
                id="maintenance-create-client"
                value={currentOrgValue}
                onChange={(event) =>
                  handleSelectTechnicianClient(event.target.value)
                }
                className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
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
            <Label htmlFor="maintenance-create-title">Título *</Label>
            <Input
              id="maintenance-create-title"
              placeholder="Ej. Revisión mensual de respaldos y discos"
              {...register('title')}
            />
            {errors.title && (
              <p className="text-destructive text-xs">{errors.title.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="maintenance-create-description">Descripción</Label>
            <textarea
              id="maintenance-create-description"
              rows={3}
              placeholder="Actividades preventivas a ejecutar..."
              className="border-border bg-bg-surface text-text-primary placeholder:text-text-secondary focus-visible:ring-ring w-full rounded-md border px-3 py-2 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
              {...register('description')}
            />
            {errors.description && (
              <p className="text-destructive text-xs">
                {errors.description.message}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="maintenance-create-scheduled-at">
                Fecha y hora programada *
              </Label>
              <Input
                id="maintenance-create-scheduled-at"
                type="datetime-local"
                {...register('scheduledAtLocal')}
              />
              {errors.scheduledAtLocal && (
                <p className="text-destructive text-xs">
                  {errors.scheduledAtLocal.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="maintenance-create-frequency">Frecuencia</Label>
              <select
                id="maintenance-create-frequency"
                className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
                {...register('frequency')}
              >
                {MAINTENANCE_FREQUENCIES.map((item) => (
                  <option key={item} value={item}>
                    {formatMaintenanceFrequency(item)}
                  </option>
                ))}
              </select>
              {errors.frequency && (
                <p className="text-destructive text-xs">
                  {errors.frequency.message}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="maintenance-create-priority">Prioridad</Label>
              <select
                id="maintenance-create-priority"
                className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
                {...register('priority')}
              >
                {MAINTENANCE_PRIORITIES.map((item) => (
                  <option key={item} value={item}>
                    {formatMaintenancePriority(item)}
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
              <Label htmlFor="maintenance-create-assignee">
                Técnico asignado
              </Label>
              {isMspAdmin ? (
                <select
                  id="maintenance-create-assignee"
                  disabled={technicianOptionsQuery.isLoading}
                  className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
                  {...register('assignedToId')}
                >
                  <option value="">Sin asignar</option>
                  {mspTechnicians.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.fullName}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  id="maintenance-create-assignee"
                  className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
                  {...register('assignedToId')}
                >
                  <option value="">Sin asignar</option>
                  {user && <option value={user.id}>Asignarme a mí</option>}
                </select>
              )}
              {errors.assignedToId && (
                <p className="text-destructive text-xs">
                  {errors.assignedToId.message}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="maintenance-create-asset">Activo vinculado</Label>
            <select
              id="maintenance-create-asset"
              disabled={
                !effectiveClientOrgId ||
                isSelectedClientSuspended ||
                assetsQuery.isLoading
              }
              className="border-border bg-bg-surface text-text-primary focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none"
              {...register('assetId')}
            >
              <option value="">Sin activo vinculado</option>
              {(assetsQuery.data?.items ?? []).map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.assetTag
                    ? `${asset.name} (${asset.assetTag})`
                    : asset.name}
                </option>
              ))}
            </select>
            {errors.assetId && (
              <p className="text-destructive text-xs">
                {errors.assetId.message}
              </p>
            )}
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
              {createMutation.isPending ? 'Guardando...' : 'Programar tarea'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
