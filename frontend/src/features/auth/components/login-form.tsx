import { useEffect, useId, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate, useSearchParams } from 'react-router';
import { isApiError, type ApiError } from '@/api/error-normalizer';
import { publishAuthEvent } from '@/api/session-coordinator';
import {
  getDefaultRouteForSession,
  getResourceForPath,
  sanitizeRedirectPath,
} from '@/app/router/route-access';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authApi } from '@/features/auth/api/auth-api';
import {
  loginSchema,
  type LoginFormValues,
} from '@/features/auth/schemas/login-schema';
import { resetTenantSessionCache } from '@/lib/query-client';
import { buildPermissionContext, can } from '@/permissions/permissions';
import { isCurrentSessionEpoch, useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';

function formatLoginErrorMessage(error: unknown): {
  message: string;
  cooldownSeconds: number | null;
} {
  if (!isApiError(error)) {
    return {
      message: 'No pudimos iniciar sesión. Intentá nuevamente.',
      cooldownSeconds: null,
    };
  }

  if (error.status === 401) {
    return {
      message: 'Credenciales inválidas',
      cooldownSeconds: null,
    };
  }

  if (error.status === 429) {
    const seconds =
      typeof error.retryAfterSeconds === 'number' && error.retryAfterSeconds > 0
        ? Math.ceil(error.retryAfterSeconds)
        : null;

    if (seconds !== null) {
      return {
        message: `Demasiadas solicitudes. Esperá ${seconds} segundos antes de volver a intentar.`,
        cooldownSeconds: seconds,
      };
    }

    return {
      message:
        'Demasiadas solicitudes. Esperá unos momentos antes de volver a intentar.',
      cooldownSeconds: null,
    };
  }

  return {
    message: error.message,
    cooldownSeconds: null,
  };
}

function resolvePostAuthDestination(safeRedirect: string | null): string {
  const nextCtx = buildPermissionContext(useAuthStore.getState());
  if (safeRedirect) {
    const resource = getResourceForPath(safeRedirect);
    if (resource === null || can(nextCtx, resource, 'read')) {
      return safeRedirect;
    }
  }
  return getDefaultRouteForSession(nextCtx);
}

function buildSelectOrganizationUrl(safeRedirect: string | null): string {
  if (!safeRedirect) {
    return ROUTE_PATHS.SELECT_ORGANIZATION;
  }
  return `${ROUTE_PATHS.SELECT_ORGANIZATION}?redirect=${encodeURIComponent(safeRedirect)}`;
}

export function LoginForm() {
  const emailId = useId();
  const passwordId = useId();
  const emailErrorId = useId();
  const passwordErrorId = useId();

  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [cooldownRemaining, setCooldownRemaining] = useState<number>(0);

  useEffect(() => {
    if (cooldownRemaining <= 0) {
      return;
    }

    const timer = window.setInterval(() => {
      setCooldownRemaining((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [cooldownRemaining]);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const loginMutation = useMutation({
    mutationFn: async (values: LoginFormValues) => {
      const capturedEpoch = useAuthStore.getState().sessionEpoch;
      const safeRedirect = sanitizeRedirectPath(searchParams.get('redirect'));
      const session = await authApi.login(values);

      if (!isCurrentSessionEpoch(capturedEpoch)) {
        return;
      }

      // Caso PLATFORM_ADMIN o sesión ya activa sin selección de organización
      if (!session.requiresOrganizationSelection && session.accessToken !== null) {
        await resetTenantSessionCache({
          queryClient,
          applySessionTransition: () => {
            useAuthStore.getState().setSession(session);
            useUiStore.getState().setContextBanner(null);
          },
        });

        publishAuthEvent({
          type: 'SESSION_ESTABLISHED',
          userId: session.user.id,
          activeOrganizationId: session.activeOrganization?.id ?? null,
          requiresOrganizationSelection: false,
        });

        navigate(resolvePostAuthDestination(safeRedirect), { replace: true });
        return;
      }

      // Caso usuario normal con una única organización: auto-selección transparente secuencial
      const singleOrg =
        session.organizations.length === 1 ? session.organizations[0] : undefined;

      if (singleOrg) {
        try {
          const activeSession = await authApi.selectOrganization(singleOrg.id);
          if (!isCurrentSessionEpoch(capturedEpoch)) {
            return;
          }

          await resetTenantSessionCache({
            queryClient,
            applySessionTransition: () => {
              useAuthStore.getState().setSession(activeSession);
              useUiStore.getState().setContextBanner(null);
            },
          });

          publishAuthEvent({
            type: 'SESSION_ESTABLISHED',
            userId: activeSession.user.id,
            activeOrganizationId:
              activeSession.activeOrganization?.id ?? singleOrg.id,
            requiresOrganizationSelection: false,
          });

          navigate(resolvePostAuthDestination(safeRedirect), { replace: true });
          return;
        } catch {
          if (!isCurrentSessionEpoch(capturedEpoch)) {
            return;
          }

          await resetTenantSessionCache({
            queryClient,
            applySessionTransition: () => {
              useAuthStore.getState().setSession(session);
              useUiStore.getState().setContextBanner(null);
            },
          });

          publishAuthEvent({
            type: 'SESSION_ESTABLISHED',
            userId: session.user.id,
            activeOrganizationId: null,
            requiresOrganizationSelection: true,
          });

          navigate(buildSelectOrganizationUrl(safeRedirect), {
            replace: true,
            state: {
              autoSelectError:
                'No pudimos seleccionar tu organización automáticamente. Elegila manualmente para continuar.',
            },
          });
          return;
        }
      }

      // Caso usuario normal con múltiples organizaciones
      await resetTenantSessionCache({
        queryClient,
        applySessionTransition: () => {
          useAuthStore.getState().setSession(session);
          useUiStore.getState().setContextBanner(null);
        },
      });

      publishAuthEvent({
        type: 'SESSION_ESTABLISHED',
        userId: session.user.id,
        activeOrganizationId: null,
        requiresOrganizationSelection: true,
      });

      navigate(buildSelectOrganizationUrl(safeRedirect), { replace: true });
    },
    onError: (error: ApiError | unknown) => {
      const formatted = formatLoginErrorMessage(error);
      setServerError(formatted.message);
      if (formatted.cooldownSeconds !== null) {
        setCooldownRemaining(formatted.cooldownSeconds);
      }
    },
  });

  const onSubmit = handleSubmit((values) => {
    if (cooldownRemaining > 0) {
      return;
    }
    setServerError(null);
    loginMutation.mutate(values);
  });

  const isDisabled = loginMutation.isPending || cooldownRemaining > 0;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {serverError ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertDescription>{serverError}</AlertDescription>
        </Alert>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor={emailId}>Correo electrónico</Label>
        <div className="relative">
          <Mail
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-secondary"
            aria-hidden="true"
          />
          <Input
            id={emailId}
            type="email"
            autoComplete="email"
            placeholder="nombre@empresa.com"
            className="h-10 pl-9"
            aria-invalid={errors.email ? 'true' : 'false'}
            aria-describedby={errors.email ? emailErrorId : undefined}
            disabled={loginMutation.isPending}
            {...register('email')}
          />
        </div>
        {errors.email ? (
          <p
            id={emailErrorId}
            className="text-xs font-medium text-status-danger-text"
          >
            {errors.email.message}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={passwordId}>Contraseña</Label>
        <div className="relative">
          <Lock
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-secondary"
            aria-hidden="true"
          />
          <Input
            id={passwordId}
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            placeholder="Ingresá tu contraseña"
            className="h-10 pr-10 pl-9"
            aria-invalid={errors.password ? 'true' : 'false'}
            aria-describedby={errors.password ? passwordErrorId : undefined}
            disabled={loginMutation.isPending}
            {...register('password')}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={
              showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
            }
            aria-pressed={showPassword}
            className="absolute top-1/2 right-2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-sm text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {showPassword ? (
              <EyeOff className="size-4" aria-hidden="true" />
            ) : (
              <Eye className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>
        {errors.password ? (
          <p
            id={passwordErrorId}
            className="text-xs font-medium text-status-danger-text"
          >
            {errors.password.message}
          </p>
        ) : null}
      </div>

      <Button
        type="submit"
        disabled={isDisabled}
        className="h-10 w-full bg-[#2563eb] font-medium text-white hover:bg-[#1d4ed8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {loginMutation.isPending
          ? 'Ingresando...'
          : cooldownRemaining > 0
            ? `Esperá ${cooldownRemaining}s`
            : 'Ingresar'}
      </Button>
    </form>
  );
}
