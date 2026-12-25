import { useState, type FormEventHandler } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircleIcon } from 'lucide-react';
import { useForm, useWatch, type UseFormRegisterReturn } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { isApiError } from '@/api/error-normalizer';
import type {
  AssetAssignedUserSummary,
  AssetResponse,
  AssetStatus,
  CreateAssetRequest,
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
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { getCurrentScopeKey, queryKeys } from '@/lib/query-keys';
import { useCreateAsset, useUpdateAsset } from '../hooks/use-assets';
import type { AssetsTargetOrganization } from '../hooks/use-assets-target-organization';
import {
  formatAssetCategory,
  formatAssetStatus,
} from '../lib/asset-formatters';
import {
  ASSET_CATEGORIES,
  ASSET_STATUSES,
  CREATE_ASSET_STATUSES,
  buildAssetUpdatePayload,
  createAssetSchema,
  hasAssetChanges,
  updateAssetSchema,
  type CreateAssetFormValues,
  type NormalizedAssetValues,
  type UpdateAssetFormValues,
} from '../schemas/asset-schema';
import {
  parseAssetSpecifications,
  type AssetSpecifications,
} from '../schemas/asset-specifications';
import { AssetAssigneePicker } from './asset-assignee-picker';
import { AssetSpecificationsEditor } from './asset-specifications-editor';

export interface AssetFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'create' | 'edit';
  asset: AssetResponse | null;
  organization: AssetsTargetOrganization | null;
  canAssign: boolean;
  onSuccess?: (asset: AssetResponse) => void;
  onNotFound?: () => void;
}

type CreateAssetFormInput = z.input<typeof createAssetSchema>;
type UpdateAssetFormInput = z.input<typeof updateAssetSchema>;

interface AssetFormRegistrations {
  name: UseFormRegisterReturn<'name'>;
  assetTag: UseFormRegisterReturn<'assetTag'>;
  category: UseFormRegisterReturn<'category'>;
  status: UseFormRegisterReturn<'status'>;
  brand: UseFormRegisterReturn<'brand'>;
  model: UseFormRegisterReturn<'model'>;
  serialNumber: UseFormRegisterReturn<'serialNumber'>;
  location: UseFormRegisterReturn<'location'>;
  notes: UseFormRegisterReturn<'notes'>;
}

interface AssetFormFieldErrors {
  name?: string;
  assetTag?: string;
  category?: string;
  status?: string;
  assignedUserId?: string;
  brand?: string;
  model?: string;
  serialNumber?: string;
  location?: string;
  notes?: string;
  specifications?: string;
}

function toNormalizedInitial(asset: AssetResponse): NormalizedAssetValues {
  const trimmedTag = asset.assetTag?.trim() ?? '';
  return {
    name: asset.name.trim(),
    assetTag: trimmedTag ? trimmedTag.toUpperCase() : null,
    category: asset.category,
    status: asset.status,
    assignedUserId: asset.assignedUserId ?? null,
    brand: asset.brand?.trim() || null,
    model: asset.model?.trim() || null,
    serialNumber: asset.serialNumber?.trim() || null,
    location: asset.location?.trim() || null,
    notes: asset.notes?.trim() || null,
    specifications: parseAssetSpecifications(asset.specifications),
  };
}

function isAssetTagConflict(message: string): boolean {
  const isLifecycleOrSuspension = /retirad|retired|suspend/i.test(message);
  if (isLifecycleOrSuspension) {
    return false;
  }
  return /etiqueta|assetTag|c[oó]digo|duplicad|ya existe|en uso/i.test(message);
}

function extractStringErrorMessage(
  error: { message?: unknown } | undefined,
): string | undefined {
  return typeof error?.message === 'string' ? error.message : undefined;
}

export function AssetFormDialog({
  open,
  onOpenChange,
  mode,
  asset,
  organization,
  canAssign,
  onSuccess,
  onNotFound,
}: AssetFormDialogProps) {
  if (!open || !organization) {
    return null;
  }

  if (mode === 'edit' && !asset) {
    return null;
  }

  if (mode === 'create') {
    return (
      <CreateAssetFormDialogContent
        key={`create:${organization.id}`}
        onOpenChange={onOpenChange}
        organization={organization}
        canAssign={canAssign}
        onSuccess={onSuccess}
        onNotFound={onNotFound}
      />
    );
  }

  if (!asset) {
    return null;
  }

  return (
    <EditAssetFormDialogContent
      key={`edit:${asset.id}:${organization.id}`}
      onOpenChange={onOpenChange}
      asset={asset}
      organization={organization}
      canAssign={canAssign}
      onSuccess={onSuccess}
      onNotFound={onNotFound}
    />
  );
}

function CreateAssetFormDialogContent({
  onOpenChange,
  organization,
  canAssign,
  onSuccess,
  onNotFound,
}: {
  onOpenChange: (open: boolean) => void;
  organization: AssetsTargetOrganization;
  canAssign: boolean;
  onSuccess?: (asset: AssetResponse) => void;
  onNotFound?: () => void;
}) {
  const queryClient = useQueryClient();
  const createMutation = useCreateAsset();

  const [formError, setFormError] = useState<string | null>(null);
  const [areSpecsValid, setAreSpecsValid] = useState(true);
  const [selectedAssignee, setSelectedAssignee] =
    useState<AssetAssignedUserSummary | null>(null);

  const {
    register,
    handleSubmit,
    control,
    setValue,
    setError,
    formState: { errors, isSubmitted },
  } = useForm<CreateAssetFormInput, unknown, CreateAssetFormValues>({
    resolver: zodResolver(createAssetSchema),
    defaultValues: {
      name: '',
      assetTag: '',
      category: 'WORKSTATION',
      status: 'ACTIVE',
      assignedUserId: '',
      brand: '',
      model: '',
      serialNumber: '',
      location: '',
      notes: '',
      specifications: null,
    },
  });

  const currentStatus = useWatch({ control, name: 'status' }) ?? 'ACTIVE';
  const currentAssignedUserId =
    useWatch({ control, name: 'assignedUserId' }) ?? '';

  const isAssigneeDisabled = currentStatus === 'IN_STOCK';
  const isSubmitting = createMutation.isPending;

  const statusRegistration = register('status', {
    onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
      if (event.target.value === 'IN_STOCK') {
        setValue('assignedUserId', '', { shouldValidate: isSubmitted });
        setSelectedAssignee(null);
      }
    },
  });

  const handleAssigneeChange = (
    nextAssignee: AssetAssignedUserSummary | null,
  ) => {
    setSelectedAssignee(nextAssignee);
    setValue('assignedUserId', nextAssignee?.id ?? '', {
      shouldValidate: isSubmitted,
    });
  };

  const handleSpecificationsChange = (
    nextSpecs: AssetSpecifications | null,
  ) => {
    setValue('specifications', nextSpecs, { shouldValidate: isSubmitted });
  };

  const onSubmit = async (values: CreateAssetFormValues) => {
    if (!areSpecsValid) {
      return;
    }

    setFormError(null);

    try {
      const payload: CreateAssetRequest = {
        organizationId: organization.id,
        name: values.name,
        assetTag: values.assetTag,
        category: values.category,
        status: values.status,
        assignedUserId: values.assignedUserId,
        brand: values.brand,
        model: values.model,
        serialNumber: values.serialNumber,
        location: values.location,
        notes: values.notes,
        specifications: values.specifications,
      };

      const created = await createMutation.mutateAsync(payload);
      toast.success('Activo creado correctamente');
      onOpenChange(false);
      onSuccess?.(created);
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        toast.error(error.message || 'Activo o empresa cliente no encontrado');
        await queryClient.invalidateQueries({
          queryKey: queryKeys.assets.all(getCurrentScopeKey()),
        });
        onOpenChange(false);
        onNotFound?.();
        return;
      }

      if (
        isApiError(error) &&
        error.status === 409 &&
        isAssetTagConflict(error.message)
      ) {
        setError('assetTag', {
          type: 'server',
          message:
            error.message ||
            'La etiqueta ya está en uso en esta empresa cliente.',
        });
        return;
      }

      setFormError(formatApiErrorMessage(error));
    }
  };

  return (
    <AssetFormDialogView
      mode="create"
      organization={organization}
      canAssign={canAssign}
      isRetired={false}
      isAssigneeDisabled={isAssigneeDisabled}
      isSubmitting={isSubmitting}
      canSubmit={!isSubmitting && areSpecsValid}
      formError={formError}
      assigneeId={
        isAssigneeDisabled ? null : currentAssignedUserId.trim() || null
      }
      assignee={isAssigneeDisabled ? null : selectedAssignee}
      initialSpecifications={null}
      statusOptions={CREATE_ASSET_STATUSES}
      registrations={{
        name: register('name'),
        assetTag: register('assetTag'),
        category: register('category'),
        status: statusRegistration,
        brand: register('brand'),
        model: register('model'),
        serialNumber: register('serialNumber'),
        location: register('location'),
        notes: register('notes'),
      }}
      fieldErrors={{
        name: errors.name?.message,
        assetTag: errors.assetTag?.message,
        category: errors.category?.message,
        status: errors.status?.message,
        assignedUserId: errors.assignedUserId?.message,
        brand: errors.brand?.message,
        model: errors.model?.message,
        serialNumber: errors.serialNumber?.message,
        location: errors.location?.message,
        notes: errors.notes?.message,
        specifications: extractStringErrorMessage(errors.specifications),
      }}
      onOpenChange={onOpenChange}
      onSubmit={handleSubmit(onSubmit)}
      onAssigneeChange={handleAssigneeChange}
      onSpecificationsChange={handleSpecificationsChange}
      onSpecificationsValidityChange={setAreSpecsValid}
    />
  );
}

function EditAssetFormDialogContent({
  onOpenChange,
  asset,
  organization,
  canAssign,
  onSuccess,
  onNotFound,
}: {
  onOpenChange: (open: boolean) => void;
  asset: AssetResponse;
  organization: AssetsTargetOrganization;
  canAssign: boolean;
  onSuccess?: (asset: AssetResponse) => void;
  onNotFound?: () => void;
}) {
  const queryClient = useQueryClient();
  const updateMutation = useUpdateAsset();

  const [formError, setFormError] = useState<string | null>(null);
  const [areSpecsValid, setAreSpecsValid] = useState(true);
  const [selectedAssignee, setSelectedAssignee] =
    useState<AssetAssignedUserSummary | null>(() => asset.assignedUser ?? null);

  const initialNormalized = toNormalizedInitial(asset);
  const isRetired = asset.status === 'RETIRED';

  const {
    register,
    handleSubmit,
    control,
    setValue,
    setError,
    formState: { errors, isSubmitted },
  } = useForm<UpdateAssetFormInput, unknown, UpdateAssetFormValues>({
    resolver: zodResolver(updateAssetSchema),
    defaultValues: {
      name: asset.name,
      assetTag: asset.assetTag ?? '',
      category: asset.category,
      status: asset.status,
      assignedUserId: asset.assignedUserId ?? '',
      brand: asset.brand ?? '',
      model: asset.model ?? '',
      serialNumber: asset.serialNumber ?? '',
      location: asset.location ?? '',
      notes: asset.notes ?? '',
      specifications: initialNormalized.specifications,
    },
  });

  const watchedName = useWatch({ control, name: 'name' }) ?? '';
  const watchedAssetTag = useWatch({ control, name: 'assetTag' }) ?? '';
  const watchedCategory =
    useWatch({ control, name: 'category' }) ?? initialNormalized.category;
  const currentStatus = useWatch({ control, name: 'status' }) ?? asset.status;
  const currentAssignedUserId =
    useWatch({ control, name: 'assignedUserId' }) ?? '';
  const watchedBrand = useWatch({ control, name: 'brand' }) ?? '';
  const watchedModel = useWatch({ control, name: 'model' }) ?? '';
  const watchedSerialNumber = useWatch({ control, name: 'serialNumber' }) ?? '';
  const watchedLocation = useWatch({ control, name: 'location' }) ?? '';
  const watchedNotes = useWatch({ control, name: 'notes' }) ?? '';
  const currentSpecifications =
    useWatch({ control, name: 'specifications' }) ?? null;

  const isStatusWithoutAssignee =
    currentStatus === 'IN_STOCK' || currentStatus === 'RETIRED';
  const isAssigneeDisabled = isRetired || isStatusWithoutAssignee;

  const trimmedTag = watchedAssetTag.trim();
  const currentNormalized: NormalizedAssetValues = {
    name: watchedName.trim(),
    assetTag: trimmedTag ? trimmedTag.toUpperCase() : null,
    category: watchedCategory,
    status: currentStatus,
    assignedUserId: currentAssignedUserId.trim() || null,
    brand: watchedBrand.trim() || null,
    model: watchedModel.trim() || null,
    serialNumber: watchedSerialNumber.trim() || null,
    location: watchedLocation.trim() || null,
    notes: watchedNotes.trim() || null,
    specifications: currentSpecifications,
  };

  const hasEditChanges = hasAssetChanges(
    buildAssetUpdatePayload(initialNormalized, currentNormalized),
  );

  const isSubmitting = updateMutation.isPending;

  const statusRegistration = register('status', {
    onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
      const nextStatus = event.target.value as AssetStatus;
      if (nextStatus === 'IN_STOCK' || nextStatus === 'RETIRED') {
        setValue('assignedUserId', '', { shouldValidate: isSubmitted });
        setSelectedAssignee(null);
      }
    },
  });

  const handleAssigneeChange = (
    nextAssignee: AssetAssignedUserSummary | null,
  ) => {
    setSelectedAssignee(nextAssignee);
    setValue('assignedUserId', nextAssignee?.id ?? '', {
      shouldValidate: isSubmitted,
    });
  };

  const handleSpecificationsChange = (
    nextSpecs: AssetSpecifications | null,
  ) => {
    setValue('specifications', nextSpecs, { shouldValidate: isSubmitted });
  };

  const onSubmit = async (values: UpdateAssetFormValues) => {
    if (!areSpecsValid) {
      return;
    }

    setFormError(null);

    try {
      const delta = buildAssetUpdatePayload(initialNormalized, values);
      if (!hasAssetChanges(delta)) {
        return;
      }

      const updated = await updateMutation.mutateAsync({
        id: asset.id,
        payload: delta,
      });
      toast.success('Activo actualizado correctamente');
      onOpenChange(false);
      onSuccess?.(updated);
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        toast.error(error.message || 'Activo o empresa cliente no encontrado');
        await queryClient.invalidateQueries({
          queryKey: queryKeys.assets.all(getCurrentScopeKey()),
        });
        onOpenChange(false);
        onNotFound?.();
        return;
      }

      if (isApiError(error) && error.status === 409) {
        if (isAssetTagConflict(error.message)) {
          setError('assetTag', {
            type: 'server',
            message:
              error.message ||
              'La etiqueta ya está en uso en esta empresa cliente.',
          });
          return;
        }

        await queryClient.invalidateQueries({
          queryKey: queryKeys.assets.all(getCurrentScopeKey()),
        });
        setFormError(formatApiErrorMessage(error));
        return;
      }

      setFormError(formatApiErrorMessage(error));
    }
  };

  return (
    <AssetFormDialogView
      mode="edit"
      organization={organization}
      canAssign={canAssign}
      isRetired={isRetired}
      isAssigneeDisabled={isAssigneeDisabled}
      isSubmitting={isSubmitting}
      canSubmit={!isSubmitting && areSpecsValid && hasEditChanges}
      formError={formError}
      assigneeId={
        isAssigneeDisabled ? null : currentAssignedUserId.trim() || null
      }
      assignee={isAssigneeDisabled ? null : selectedAssignee}
      initialSpecifications={initialNormalized.specifications}
      statusOptions={ASSET_STATUSES}
      registrations={{
        name: register('name'),
        assetTag: register('assetTag'),
        category: register('category'),
        status: statusRegistration,
        brand: register('brand'),
        model: register('model'),
        serialNumber: register('serialNumber'),
        location: register('location'),
        notes: register('notes'),
      }}
      fieldErrors={{
        name: errors.name?.message,
        assetTag: errors.assetTag?.message,
        category: errors.category?.message,
        status: errors.status?.message,
        assignedUserId: errors.assignedUserId?.message,
        brand: errors.brand?.message,
        model: errors.model?.message,
        serialNumber: errors.serialNumber?.message,
        location: errors.location?.message,
        notes: errors.notes?.message,
        specifications: extractStringErrorMessage(errors.specifications),
      }}
      onOpenChange={onOpenChange}
      onSubmit={handleSubmit(onSubmit)}
      onAssigneeChange={handleAssigneeChange}
      onSpecificationsChange={handleSpecificationsChange}
      onSpecificationsValidityChange={setAreSpecsValid}
    />
  );
}

interface AssetFormDialogViewProps {
  mode: 'create' | 'edit';
  organization: AssetsTargetOrganization;
  canAssign: boolean;
  isRetired: boolean;
  isAssigneeDisabled: boolean;
  isSubmitting: boolean;
  canSubmit: boolean;
  formError: string | null;
  assigneeId: string | null;
  assignee: AssetAssignedUserSummary | null;
  initialSpecifications: AssetSpecifications | null;
  statusOptions: readonly AssetStatus[];
  registrations: AssetFormRegistrations;
  fieldErrors: AssetFormFieldErrors;
  onOpenChange: (open: boolean) => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onAssigneeChange: (assignee: AssetAssignedUserSummary | null) => void;
  onSpecificationsChange: (specs: AssetSpecifications | null) => void;
  onSpecificationsValidityChange: (isValid: boolean) => void;
}

function AssetFormDialogView({
  mode,
  organization,
  canAssign,
  isRetired,
  isAssigneeDisabled,
  isSubmitting,
  canSubmit,
  formError,
  assigneeId,
  assignee,
  initialSpecifications,
  statusOptions,
  registrations,
  fieldErrors,
  onOpenChange,
  onSubmit,
  onAssigneeChange,
  onSpecificationsChange,
  onSpecificationsValidityChange,
}: AssetFormDialogViewProps) {
  return (
    <Dialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isSubmitting) {
          onOpenChange(false);
        }
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? 'Nuevo activo' : 'Editar activo'}
          </DialogTitle>
          <DialogDescription>
            {mode === 'create'
              ? `Registrá un nuevo activo en ${organization.name}.`
              : `Modificá los datos del activo seleccionado en ${organization.name}.`}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {formError && (
            <Alert variant="destructive">
              <AlertCircleIcon className="size-4" />
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="asset-name">Nombre *</Label>
              <Input
                id="asset-name"
                placeholder="Ej. Laptop Dell Latitude 5540"
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={
                  fieldErrors.name ? 'asset-name-error' : undefined
                }
                disabled={isSubmitting}
                {...registrations.name}
              />
              {fieldErrors.name && (
                <p
                  id="asset-name-error"
                  role="alert"
                  className="text-destructive text-xs font-medium"
                >
                  {fieldErrors.name}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="asset-tag">Etiqueta de activo</Label>
              <Input
                id="asset-tag"
                placeholder="Ej. NB-001"
                aria-invalid={Boolean(fieldErrors.assetTag)}
                aria-describedby={
                  fieldErrors.assetTag ? 'asset-tag-error' : 'asset-tag-hint'
                }
                disabled={isSubmitting}
                {...registrations.assetTag}
              />
              <p id="asset-tag-hint" className="text-text-secondary text-xs">
                Opcional. Se normaliza a mayúsculas y debe ser única por
                empresa.
              </p>
              {fieldErrors.assetTag && (
                <p
                  id="asset-tag-error"
                  role="alert"
                  className="text-destructive text-xs font-medium"
                >
                  {fieldErrors.assetTag}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="asset-category">Categoría *</Label>
              <select
                id="asset-category"
                disabled={isSubmitting}
                aria-invalid={Boolean(fieldErrors.category)}
                className="border-input bg-bg-surface text-text-primary focus-visible:outline-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
                {...registrations.category}
              >
                {ASSET_CATEGORIES.map((option) => (
                  <option key={option} value={option}>
                    {formatAssetCategory(option)}
                  </option>
                ))}
              </select>
              {fieldErrors.category && (
                <p
                  role="alert"
                  className="text-destructive text-xs font-medium"
                >
                  {fieldErrors.category}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="asset-status">Estado *</Label>
              <select
                id="asset-status"
                disabled={isSubmitting || isRetired}
                aria-invalid={Boolean(fieldErrors.status)}
                className="border-input bg-bg-surface text-text-primary focus-visible:outline-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
                {...registrations.status}
              >
                {statusOptions.map((option) => (
                  <option key={option} value={option}>
                    {formatAssetStatus(option)}
                  </option>
                ))}
              </select>
              {isRetired && (
                <p className="text-text-secondary text-xs">
                  El estado Retirado es terminal y no puede modificarse.
                </p>
              )}
              {fieldErrors.status && (
                <p
                  role="alert"
                  className="text-destructive text-xs font-medium"
                >
                  {fieldErrors.status}
                </p>
              )}
            </div>
          </div>

          <AssetAssigneePicker
            organizationId={organization.id}
            value={assigneeId}
            assignee={assignee}
            canAssign={canAssign}
            disabled={isSubmitting || isAssigneeDisabled}
            onChange={onAssigneeChange}
            error={fieldErrors.assignedUserId}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="asset-brand">Marca</Label>
              <Input
                id="asset-brand"
                placeholder="Ej. Dell"
                aria-invalid={Boolean(fieldErrors.brand)}
                disabled={isSubmitting}
                {...registrations.brand}
              />
              {fieldErrors.brand && (
                <p
                  role="alert"
                  className="text-destructive text-xs font-medium"
                >
                  {fieldErrors.brand}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="asset-model">Modelo</Label>
              <Input
                id="asset-model"
                placeholder="Ej. Latitude 5540"
                aria-invalid={Boolean(fieldErrors.model)}
                disabled={isSubmitting}
                {...registrations.model}
              />
              {fieldErrors.model && (
                <p
                  role="alert"
                  className="text-destructive text-xs font-medium"
                >
                  {fieldErrors.model}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="asset-serial">Número de serie</Label>
              <Input
                id="asset-serial"
                placeholder="Ej. SN-987654321"
                aria-invalid={Boolean(fieldErrors.serialNumber)}
                disabled={isSubmitting}
                {...registrations.serialNumber}
              />
              {fieldErrors.serialNumber && (
                <p
                  role="alert"
                  className="text-destructive text-xs font-medium"
                >
                  {fieldErrors.serialNumber}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="asset-location">Ubicación</Label>
              <Input
                id="asset-location"
                placeholder="Ej. Piso 2 - Recepción"
                aria-invalid={Boolean(fieldErrors.location)}
                disabled={isSubmitting}
                {...registrations.location}
              />
              {fieldErrors.location && (
                <p
                  role="alert"
                  className="text-destructive text-xs font-medium"
                >
                  {fieldErrors.location}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="asset-notes">Notas</Label>
            <textarea
              id="asset-notes"
              rows={3}
              placeholder="Observaciones adicionales sobre el activo..."
              aria-invalid={Boolean(fieldErrors.notes)}
              disabled={isSubmitting}
              className="border-input bg-bg-surface text-text-primary placeholder:text-text-secondary focus-visible:outline-ring flex w-full rounded-md border px-3 py-2 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
              {...registrations.notes}
            />
            {fieldErrors.notes && (
              <p role="alert" className="text-destructive text-xs font-medium">
                {fieldErrors.notes}
              </p>
            )}
          </div>

          <AssetSpecificationsEditor
            value={initialSpecifications}
            disabled={isSubmitting}
            error={fieldErrors.specifications}
            onChange={onSpecificationsChange}
            onValidityChange={onSpecificationsValidityChange}
          />

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {isSubmitting
                ? 'Guardando...'
                : mode === 'create'
                  ? 'Crear activo'
                  : 'Guardar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
