import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircleIcon } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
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
import { formatAssetCategory, formatAssetStatus } from '../lib/asset-formatters';
import {
  ASSET_CATEGORIES,
  ASSET_STATUSES,
  CREATE_ASSET_STATUSES,
  buildAssetUpdatePayload,
  createAssetSchema,
  hasAssetChanges,
  updateAssetSchema,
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

type AssetFormInput = z.input<typeof updateAssetSchema>;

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

  return (
    <AssetFormDialogContent
      key={`${mode}:${asset?.id ?? 'new'}:${organization.id}`}
      onOpenChange={onOpenChange}
      mode={mode}
      asset={asset}
      organization={organization}
      canAssign={canAssign}
      onSuccess={onSuccess}
      onNotFound={onNotFound}
    />
  );
}

function AssetFormDialogContent({
  onOpenChange,
  mode,
  asset,
  organization,
  canAssign,
  onSuccess,
  onNotFound,
}: Omit<AssetFormDialogProps, 'open'> & {
  organization: AssetsTargetOrganization;
}) {
  const queryClient = useQueryClient();
  const createMutation = useCreateAsset();
  const updateMutation = useUpdateAsset();

  const [formError, setFormError] = useState<string | null>(null);
  const [areSpecsValid, setAreSpecsValid] = useState(true);
  const [selectedAssignee, setSelectedAssignee] =
    useState<AssetAssignedUserSummary | null>(() =>
      mode === 'edit' ? (asset?.assignedUser ?? null) : null,
    );

  const initialNormalized =
    mode === 'edit' && asset ? toNormalizedInitial(asset) : null;

  const isRetired = mode === 'edit' && asset?.status === 'RETIRED';

  const schema = mode === 'create' ? createAssetSchema : updateAssetSchema;

  const {
    register,
    handleSubmit,
    control,
    setValue,
    setError,
    formState: { errors, isSubmitted },
  } = useForm<AssetFormInput, unknown, UpdateAssetFormValues>({
    resolver: zodResolver(schema),
    defaultValues:
      mode === 'edit' && asset
        ? {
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
            specifications: parseAssetSpecifications(asset.specifications),
          }
        : {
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

  const watchedValues = useWatch({ control });
  const currentStatus = watchedValues.status ?? (asset?.status ?? 'ACTIVE');
  const currentAssignedUserId = watchedValues.assignedUserId ?? '';
  const currentSpecifications =
    (watchedValues.specifications as AssetSpecifications | null | undefined) ??
    null;

  const isStatusWithoutAssignee =
    currentStatus === 'IN_STOCK' || currentStatus === 'RETIRED';
  const isAssigneeDisabled = isRetired || isStatusWithoutAssignee;

  const hasEditChanges = (() => {
    if (mode !== 'edit' || !initialNormalized) {
      return false;
    }

    const trimmedTag = (watchedValues.assetTag ?? '').trim();
    const currentNormalized: NormalizedAssetValues = {
      name: (watchedValues.name ?? '').trim(),
      assetTag: trimmedTag ? trimmedTag.toUpperCase() : null,
      category: watchedValues.category ?? initialNormalized.category,
      status: currentStatus,
      assignedUserId: currentAssignedUserId.trim() || null,
      brand: (watchedValues.brand ?? '').trim() || null,
      model: (watchedValues.model ?? '').trim() || null,
      serialNumber: (watchedValues.serialNumber ?? '').trim() || null,
      location: (watchedValues.location ?? '').trim() || null,
      notes: (watchedValues.notes ?? '').trim() || null,
      specifications: currentSpecifications,
    };

    return hasAssetChanges(
      buildAssetUpdatePayload(initialNormalized, currentNormalized),
    );
  })();

  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  const statusRegistration = register('status', {
    onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
      const nextStatus = event.target.value as AssetStatus;
      if (nextStatus === 'IN_STOCK' || nextStatus === 'RETIRED') {
        setValue('assignedUserId', '', { shouldValidate: isSubmitted });
        setSelectedAssignee(null);
      }
    },
  });

  const handleAssigneeChange = (nextAssignee: AssetAssignedUserSummary | null) => {
    setSelectedAssignee(nextAssignee);
    setValue('assignedUserId', nextAssignee?.id ?? '', {
      shouldValidate: isSubmitted,
    });
  };

  const handleSpecificationsChange = (nextSpecs: AssetSpecifications | null) => {
    setValue('specifications', nextSpecs, { shouldValidate: isSubmitted });
  };

  const onSubmit = async (values: UpdateAssetFormValues) => {
    if (!areSpecsValid) {
      return;
    }

    setFormError(null);

    try {
      if (mode === 'create') {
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
        return;
      }

      if (!asset || !initialNormalized) {
        return;
      }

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

        if (mode === 'edit') {
          await queryClient.invalidateQueries({
            queryKey: queryKeys.assets.all(getCurrentScopeKey()),
          });
        }
        setFormError(formatApiErrorMessage(error));
        return;
      }

      setFormError(formatApiErrorMessage(error));
    }
  };

  const statusOptions =
    mode === 'create' ? CREATE_ASSET_STATUSES : ASSET_STATUSES;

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

        <form
          onSubmit={handleSubmit(onSubmit)}
          className="space-y-4"
          noValidate
        >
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
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'asset-name-error' : undefined}
                disabled={isSubmitting}
                {...register('name')}
              />
              {errors.name && (
                <p
                  id="asset-name-error"
                  role="alert"
                  className="text-destructive text-xs font-medium"
                >
                  {errors.name.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="asset-tag">Etiqueta de activo</Label>
              <Input
                id="asset-tag"
                placeholder="Ej. NB-001"
                aria-invalid={Boolean(errors.assetTag)}
                aria-describedby={
                  errors.assetTag ? 'asset-tag-error' : 'asset-tag-hint'
                }
                disabled={isSubmitting}
                {...register('assetTag')}
              />
              <p id="asset-tag-hint" className="text-text-secondary text-xs">
                Opcional. Se normaliza a mayúsculas y debe ser única por empresa.
              </p>
              {errors.assetTag && (
                <p
                  id="asset-tag-error"
                  role="alert"
                  className="text-destructive text-xs font-medium"
                >
                  {errors.assetTag.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="asset-category">Categoría *</Label>
              <select
                id="asset-category"
                disabled={isSubmitting}
                aria-invalid={Boolean(errors.category)}
                className="border-input bg-bg-surface text-text-primary focus-visible:outline-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
                {...register('category')}
              >
                {ASSET_CATEGORIES.map((option) => (
                  <option key={option} value={option}>
                    {formatAssetCategory(option)}
                  </option>
                ))}
              </select>
              {errors.category && (
                <p role="alert" className="text-destructive text-xs font-medium">
                  {errors.category.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="asset-status">Estado *</Label>
              <select
                id="asset-status"
                disabled={isSubmitting || isRetired}
                aria-invalid={Boolean(errors.status)}
                className="border-input bg-bg-surface text-text-primary focus-visible:outline-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
                {...statusRegistration}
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
              {errors.status && (
                <p role="alert" className="text-destructive text-xs font-medium">
                  {errors.status.message}
                </p>
              )}
            </div>
          </div>

          <AssetAssigneePicker
            organizationId={organization.id}
            value={
              isAssigneeDisabled ? null : currentAssignedUserId.trim() || null
            }
            assignee={isAssigneeDisabled ? null : selectedAssignee}
            canAssign={canAssign}
            disabled={isSubmitting || isAssigneeDisabled}
            onChange={handleAssigneeChange}
            error={errors.assignedUserId?.message}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="asset-brand">Marca</Label>
              <Input
                id="asset-brand"
                placeholder="Ej. Dell"
                aria-invalid={Boolean(errors.brand)}
                disabled={isSubmitting}
                {...register('brand')}
              />
              {errors.brand && (
                <p role="alert" className="text-destructive text-xs font-medium">
                  {errors.brand.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="asset-model">Modelo</Label>
              <Input
                id="asset-model"
                placeholder="Ej. Latitude 5540"
                aria-invalid={Boolean(errors.model)}
                disabled={isSubmitting}
                {...register('model')}
              />
              {errors.model && (
                <p role="alert" className="text-destructive text-xs font-medium">
                  {errors.model.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="asset-serial">Número de serie</Label>
              <Input
                id="asset-serial"
                placeholder="Ej. SN-987654321"
                aria-invalid={Boolean(errors.serialNumber)}
                disabled={isSubmitting}
                {...register('serialNumber')}
              />
              {errors.serialNumber && (
                <p role="alert" className="text-destructive text-xs font-medium">
                  {errors.serialNumber.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="asset-location">Ubicación</Label>
              <Input
                id="asset-location"
                placeholder="Ej. Piso 2 - Recepción"
                aria-invalid={Boolean(errors.location)}
                disabled={isSubmitting}
                {...register('location')}
              />
              {errors.location && (
                <p role="alert" className="text-destructive text-xs font-medium">
                  {errors.location.message}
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
              aria-invalid={Boolean(errors.notes)}
              disabled={isSubmitting}
              className="border-input bg-bg-surface text-text-primary placeholder:text-text-secondary focus-visible:outline-ring flex w-full rounded-md border px-3 py-2 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
              {...register('notes')}
            />
            {errors.notes && (
              <p role="alert" className="text-destructive text-xs font-medium">
                {errors.notes.message}
              </p>
            )}
          </div>

          <AssetSpecificationsEditor
            value={initialNormalized?.specifications ?? null}
            disabled={isSubmitting}
            error={errors.specifications?.message}
            onChange={handleSpecificationsChange}
            onValidityChange={setAreSpecsValid}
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
            <Button
              type="submit"
              disabled={
                isSubmitting ||
                !areSpecsValid ||
                (mode === 'edit' && !hasEditChanges)
              }
            >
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
