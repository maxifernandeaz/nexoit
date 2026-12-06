import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircleIcon } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import type {
  OrganizationResponse,
  UpdateOrganizationRequest,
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
import { getCurrentScopeKey, queryKeys } from '@/lib/query-keys';
import {
  useCreateOrganization,
  useUpdateOrganization,
} from '../hooks/use-organizations';
import { formatOrganizationErrorMessage } from '../lib/organization-formatters';
import {
  createOrganizationSchema,
  slugifyOrganizationName,
  updateOrganizationSchema,
  type CreateOrganizationFormValues,
} from '../schemas/organization-schema';

export interface OrganizationFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'create' | 'edit';
  organization: OrganizationResponse | null;
  onSuccess?: (organization: OrganizationResponse) => void;
  onNotFound?: () => void;
}

export function OrganizationFormDialog({
  open,
  onOpenChange,
  mode,
  organization,
  onSuccess,
  onNotFound,
}: OrganizationFormDialogProps) {
  if (!open) {
    return null;
  }

  return (
    <OrganizationFormDialogContent
      key={`${mode}:${organization?.id ?? 'new'}`}
      onOpenChange={onOpenChange}
      mode={mode}
      organization={organization}
      onSuccess={onSuccess}
      onNotFound={onNotFound}
    />
  );
}

function OrganizationFormDialogContent({
  onOpenChange,
  mode,
  organization,
  onSuccess,
  onNotFound,
}: Omit<OrganizationFormDialogProps, 'open'>) {
  const queryClient = useQueryClient();
  const createMutation = useCreateOrganization();
  const updateMutation = useUpdateOrganization();

  const [isSlugManuallyEdited, setIsSlugManuallyEdited] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const schema =
    mode === 'create' ? createOrganizationSchema : updateOrganizationSchema;

  const {
    register,
    handleSubmit,
    control,
    setValue,
    setError,
    formState: { errors, isSubmitted },
  } = useForm<CreateOrganizationFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: mode === 'edit' ? (organization?.name ?? '') : '',
      slug: mode === 'edit' ? (organization?.slug ?? '') : '',
    },
  });

  const watchedName = useWatch({ control, name: 'name' }) ?? '';
  const watchedSlug = useWatch({ control, name: 'slug' }) ?? '';

  const normalizedInitialName = (organization?.name ?? '').trim();
  const normalizedInitialSlug = (organization?.slug ?? '')
    .trim()
    .toLowerCase();

  const hasEditChanges =
    mode === 'edit' &&
    (watchedName.trim() !== normalizedInitialName ||
      watchedSlug.trim().toLowerCase() !== normalizedInitialSlug);

  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  const nameRegistration = register('name', {
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      if (mode === 'create' && !isSlugManuallyEdited) {
        setValue('slug', slugifyOrganizationName(event.target.value), {
          shouldValidate: isSubmitted,
        });
      }
    },
  });

  const slugRegistration = register('slug', {
    onChange: () => {
      if (mode === 'create') {
        setIsSlugManuallyEdited(true);
      }
    },
  });

  const onSubmit = async (values: CreateOrganizationFormValues) => {
    setFormError(null);

    try {
      if (mode === 'create') {
        const created = await createMutation.mutateAsync(values);
        toast.success('Organización creada correctamente');
        onOpenChange(false);
        onSuccess?.(created);
        return;
      }

      if (!organization) {
        return;
      }

      const delta: UpdateOrganizationRequest = {};
      if (values.name !== normalizedInitialName) {
        delta.name = values.name;
      }
      if (values.slug !== normalizedInitialSlug) {
        delta.slug = values.slug;
      }

      if (Object.keys(delta).length === 0) {
        return;
      }

      const updated = await updateMutation.mutateAsync({
        id: organization.id,
        payload: delta,
      });
      toast.success('Organización actualizada correctamente');
      onOpenChange(false);
      onSuccess?.(updated);
    } catch (error) {
      if (isApiError(error) && error.status === 409) {
        setError('slug', {
          type: 'server',
          message: error.message || 'El slug ya está en uso',
        });
        return;
      }

      if (isApiError(error) && error.status === 404 && mode === 'edit') {
        toast.error(error.message || 'Organización no encontrada');
        await queryClient.invalidateQueries({
          queryKey: queryKeys.organizations.all(getCurrentScopeKey()),
        });
        onOpenChange(false);
        onNotFound?.();
        return;
      }

      setFormError(formatOrganizationErrorMessage(error));
    }
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? 'Nueva organización' : 'Editar organización'}
          </DialogTitle>
          <DialogDescription>
            {mode === 'create'
              ? 'Ingresá el nombre y el slug identificador de la organización.'
              : 'Modificá el nombre o el slug de la organización seleccionada.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          {formError && (
            <Alert variant="destructive">
              <AlertCircleIcon className="size-4" />
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="organization-name">Nombre</Label>
            <Input
              id="organization-name"
              placeholder="Ej. Clínica San Martín"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={
                errors.name ? 'organization-name-error' : undefined
              }
              disabled={isSubmitting}
              {...nameRegistration}
            />
            {errors.name && (
              <p
                id="organization-name-error"
                role="alert"
                className="text-destructive text-xs font-medium"
              >
                {errors.name.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="organization-slug">Slug</Label>
            <Input
              id="organization-slug"
              placeholder="ej-clinica-san-martin"
              aria-invalid={Boolean(errors.slug)}
              aria-describedby={
                errors.slug
                  ? 'organization-slug-error'
                  : 'organization-slug-hint'
              }
              disabled={isSubmitting}
              {...slugRegistration}
            />
            <p
              id="organization-slug-hint"
              className="text-text-secondary text-xs"
            >
              Solo letras minúsculas, números y guiones internos (3 a 60
              caracteres).
            </p>
            {errors.slug && (
              <p
                id="organization-slug-error"
                role="alert"
                className="text-destructive text-xs font-medium"
              >
                {errors.slug.message}
              </p>
            )}
          </div>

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
                isSubmitting || (mode === 'edit' && !hasEditChanges)
              }
            >
              {isSubmitting
                ? 'Guardando...'
                : mode === 'create'
                  ? 'Crear organización'
                  : 'Guardar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
