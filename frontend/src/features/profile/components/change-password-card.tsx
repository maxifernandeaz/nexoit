import { useId, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircleIcon,
  EyeIcon,
  EyeOffIcon,
  KeyRoundIcon,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { isApiError } from '@/api/error-normalizer';
import type { UserSummary } from '@/api/generated';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { useChangePassword } from '../hooks/use-profile';
import {
  createChangePasswordSchema,
  type ChangePasswordFormValues,
} from '../schemas/profile-schema';

interface PasswordErrorPresentation {
  message: string;
  details: string[];
}

function formatPasswordError(error: unknown): PasswordErrorPresentation {
  if (!isApiError(error)) {
    return {
      message: 'No pudimos cambiar la contraseña. Intentá nuevamente.',
      details: [],
    };
  }

  if (error.status === 401) {
    return {
      message: 'La contraseña actual es incorrecta.',
      details: [],
    };
  }

  if (error.status === 400) {
    if (error.messages.length > 1) {
      return {
        message: 'La nueva contraseña no cumple los requisitos:',
        details: error.messages,
      };
    }

    return {
      message:
        error.messages[0] || 'La nueva contraseña no cumple los requisitos.',
      details: [],
    };
  }

  if (error.status === 409) {
    return {
      message:
        'El estado de tu cuenta cambió mientras se actualizaba la contraseña. Volvé a intentar.',
      details: [],
    };
  }

  return {
    message: formatApiErrorMessage(error, 'No pudimos cambiar la contraseña.'),
    details: [],
  };
}

export interface ChangePasswordCardProps {
  user: UserSummary;
}

export function ChangePasswordCard({ user }: ChangePasswordCardProps) {
  const currentPasswordId = useId();
  const currentPasswordErrorId = useId();
  const newPasswordId = useId();
  const newPasswordErrorId = useId();
  const requirementsId = useId();
  const confirmNewPasswordId = useId();
  const confirmNewPasswordErrorId = useId();

  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);
  const [serverError, setServerError] =
    useState<PasswordErrorPresentation | null>(null);

  const schema = useMemo(
    () =>
      createChangePasswordSchema({
        email: user.email,
        fullName: user.fullName,
      }),
    [user.email, user.fullName],
  );
  const changePassword = useChangePassword();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmNewPassword: '',
    },
  });

  const onSubmit = handleSubmit((values) => {
    setServerError(null);
    changePassword.mutate(
      {
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      },
      {
        onSuccess: () => {
          reset();
        },
        onError: (error: unknown) => {
          setServerError(formatPasswordError(error));
        },
      },
    );
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cambiar contraseña</CardTitle>
        <CardDescription>
          Actualizá tu contraseña de acceso a la plataforma.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-6">
        <Alert variant="warning">
          <AlertCircleIcon className="size-4" aria-hidden="true" />
          <AlertTitle>Se cerrarán todas tus sesiones activas</AlertTitle>
          <AlertDescription>
            Después de guardar, tu sesión actual y las demás sesiones abiertas
            se cerrarán automáticamente. Vas a volver a iniciar sesión con la
            nueva contraseña.
          </AlertDescription>
        </Alert>

        {serverError ? (
          <Alert variant="destructive">
            <AlertCircleIcon className="size-4" aria-hidden="true" />
            <AlertDescription className="space-y-2">
              <p>{serverError.message}</p>
              {serverError.details.length > 0 ? (
                <ul className="list-disc space-y-1 pl-5">
                  {serverError.details.map((detail) => (
                    <li key={detail}>{detail}</li>
                  ))}
                </ul>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        <form onSubmit={onSubmit} noValidate className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor={currentPasswordId}>Contraseña actual</Label>
            <div className="relative">
              <KeyRoundIcon
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-secondary"
                aria-hidden="true"
              />
              <Input
                id={currentPasswordId}
                type={showCurrentPassword ? 'text' : 'password'}
                autoComplete="current-password"
                className="h-10 pr-10 pl-9"
                aria-invalid={errors.currentPassword ? 'true' : 'false'}
                aria-describedby={
                  errors.currentPassword ? currentPasswordErrorId : undefined
                }
                disabled={changePassword.isPending}
                {...register('currentPassword')}
              />
              <button
                type="button"
                onClick={() => setShowCurrentPassword((prev) => !prev)}
                aria-label={
                  showCurrentPassword
                    ? 'Ocultar contraseña actual'
                    : 'Mostrar contraseña actual'
                }
                aria-pressed={showCurrentPassword}
                className="absolute top-1/2 right-2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-sm text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {showCurrentPassword ? (
                  <EyeOffIcon className="size-4" aria-hidden="true" />
                ) : (
                  <EyeIcon className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {errors.currentPassword ? (
              <p
                id={currentPasswordErrorId}
                className="text-xs font-medium text-status-danger-text"
              >
                {errors.currentPassword.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={newPasswordId}>Nueva contraseña</Label>
            <div className="relative">
              <KeyRoundIcon
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-secondary"
                aria-hidden="true"
              />
              <Input
                id={newPasswordId}
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                className="h-10 pr-10 pl-9"
                aria-invalid={errors.newPassword ? 'true' : 'false'}
                aria-describedby={
                  [
                    errors.newPassword ? newPasswordErrorId : null,
                    requirementsId,
                  ]
                    .filter((value) => value !== null)
                    .join(' ') || undefined
                }
                disabled={changePassword.isPending}
                {...register('newPassword')}
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((prev) => !prev)}
                aria-label={
                  showNewPassword
                    ? 'Ocultar nueva contraseña'
                    : 'Mostrar nueva contraseña'
                }
                aria-pressed={showNewPassword}
                className="absolute top-1/2 right-2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-sm text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {showNewPassword ? (
                  <EyeOffIcon className="size-4" aria-hidden="true" />
                ) : (
                  <EyeIcon className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {errors.newPassword ? (
              <p
                id={newPasswordErrorId}
                className="text-xs font-medium text-status-danger-text"
              >
                {errors.newPassword.message}
              </p>
            ) : null}
            <p id={requirementsId} className="text-text-secondary text-xs">
              Requisitos de la nueva contraseña:
            </p>
            <ul className="text-text-secondary list-disc space-y-1 pl-5 text-xs">
              <li>Al menos 12 caracteres y un máximo de 72 bytes UTF-8.</li>
              <li>
                Al menos 3 de 4 categorías: mayúsculas, minúsculas, números y
                símbolos.
              </li>
              <li>Distinta de la contraseña actual.</li>
              <li>
                Sin tu correo electrónico ni tokens de tu nombre completo.
              </li>
            </ul>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={confirmNewPasswordId}>
              Confirmar nueva contraseña
            </Label>
            <div className="relative">
              <KeyRoundIcon
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-secondary"
                aria-hidden="true"
              />
              <Input
                id={confirmNewPasswordId}
                type={showConfirmNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                className="h-10 pr-10 pl-9"
                aria-invalid={errors.confirmNewPassword ? 'true' : 'false'}
                aria-describedby={
                  errors.confirmNewPassword
                    ? confirmNewPasswordErrorId
                    : undefined
                }
                disabled={changePassword.isPending}
                {...register('confirmNewPassword')}
              />
              <button
                type="button"
                onClick={() => setShowConfirmNewPassword((prev) => !prev)}
                aria-label={
                  showConfirmNewPassword
                    ? 'Ocultar confirmación de contraseña'
                    : 'Mostrar confirmación de contraseña'
                }
                aria-pressed={showConfirmNewPassword}
                className="absolute top-1/2 right-2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-sm text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {showConfirmNewPassword ? (
                  <EyeOffIcon className="size-4" aria-hidden="true" />
                ) : (
                  <EyeIcon className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {errors.confirmNewPassword ? (
              <p
                id={confirmNewPasswordErrorId}
                className="text-xs font-medium text-status-danger-text"
              >
                {errors.confirmNewPassword.message}
              </p>
            ) : null}
          </div>

          <Button type="submit" disabled={changePassword.isPending}>
            {changePassword.isPending
              ? 'Actualizando...'
              : 'Actualizar contraseña'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
