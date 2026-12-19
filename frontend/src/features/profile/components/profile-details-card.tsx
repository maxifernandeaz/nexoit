import { useEffect, useId, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircleIcon } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import type { OrganizationOption, UserSummary } from '@/api/generated';
import { ScopeBadge } from '@/components/layout/scope-badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatOrganizationRole } from '@/features/auth/components/org-selector-list';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import type { TenantScope } from '@/permissions/permissions';
import { useUpdateProfile } from '../hooks/use-profile';
import {
  updateProfileSchema,
  type UpdateProfileFormValues,
} from '../schemas/profile-schema';

export interface ProfileDetailsCardProps {
  user: UserSummary;
  activeOrganization: OrganizationOption | null;
}

export function ProfileDetailsCard({
  user,
  activeOrganization,
}: ProfileDetailsCardProps) {
  const fullNameId = useId();
  const fullNameErrorId = useId();
  const [serverError, setServerError] = useState<string | null>(null);
  const updateProfile = useUpdateProfile();

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<UpdateProfileFormValues>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: { fullName: user.fullName },
  });

  useEffect(() => {
    reset({ fullName: user.fullName });
  }, [user.fullName, reset]);

  const watchedFullName = useWatch({ control, name: 'fullName' }) ?? '';
  const hasChanges = watchedFullName.trim() !== user.fullName;

  const onSubmit = handleSubmit((values) => {
    setServerError(null);
    updateProfile.mutate(
      { fullName: values.fullName },
      {
        onError: (error: unknown) => {
          setServerError(
            formatApiErrorMessage(
              error,
              'No pudimos actualizar tus datos personales.',
            ),
          );
        },
      },
    );
  });

  const scope: TenantScope =
    user.platformRole === 'PLATFORM_ADMIN'
      ? 'PLATFORM'
      : (activeOrganization?.type ?? 'NONE');
  const role = activeOrganization?.role ?? user.platformRole;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Datos personales</CardTitle>
        <CardDescription>
          Consultá tu identidad y actualizá tu nombre completo.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-6">
        <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <div className="space-y-1">
            <dt className="text-text-secondary text-xs font-medium">
              Correo electrónico
            </dt>
            <dd className="text-text-primary break-all">{user.email}</dd>
            <dd className="text-text-secondary text-xs">
              El correo electrónico no se puede modificar.
            </dd>
          </div>

          <div className="space-y-1">
            <dt className="text-text-secondary text-xs font-medium">Rol</dt>
            <dd className="text-text-primary">
              {role ? formatOrganizationRole(role) : 'Sin rol asignado'}
            </dd>
            <dd className="flex flex-wrap items-center gap-2">
              <span className="text-text-secondary text-xs">Ámbito</span>
              <ScopeBadge scope={scope} />
            </dd>
          </div>

          <div className="space-y-1 sm:col-span-2">
            <dt className="text-text-secondary text-xs font-medium">
              Identificador de usuario
            </dt>
            <dd className="text-text-secondary font-mono text-xs break-all">
              {user.id}
            </dd>
          </div>
        </dl>

        {serverError ? (
          <Alert variant="destructive">
            <AlertCircleIcon className="size-4" aria-hidden="true" />
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        ) : null}

        <form onSubmit={onSubmit} noValidate className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor={fullNameId}>Nombre completo</Label>
            <Input
              id={fullNameId}
              type="text"
              autoComplete="name"
              maxLength={120}
              aria-invalid={errors.fullName ? 'true' : 'false'}
              aria-describedby={errors.fullName ? fullNameErrorId : undefined}
              disabled={updateProfile.isPending}
              {...register('fullName')}
            />
            {errors.fullName ? (
              <p
                id={fullNameErrorId}
                className="text-xs font-medium text-status-danger-text"
              >
                {errors.fullName.message}
              </p>
            ) : null}
          </div>

          <p className="text-text-secondary text-xs" aria-live="polite">
            {hasChanges
              ? 'Tenés cambios sin guardar.'
              : 'No hay cambios pendientes.'}
          </p>

          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              disabled={!hasChanges || updateProfile.isPending}
            >
              {updateProfile.isPending ? 'Guardando...' : 'Guardar cambios'}
            </Button>
            {hasChanges ? (
              <Button
                type="button"
                variant="outline"
                disabled={updateProfile.isPending}
                onClick={() => reset({ fullName: user.fullName })}
              >
                Descartar cambios
              </Button>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
