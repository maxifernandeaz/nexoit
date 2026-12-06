import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, LogOut } from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { isApiError } from '@/api/error-normalizer';
import { publishAuthEvent } from '@/api/session-coordinator';
import {
  getDefaultRouteForSession,
  getResourceForPath,
  sanitizeRedirectPath,
} from '@/app/router/route-access';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { authApi } from '@/features/auth/api/auth-api';
import { OrgSelectorList } from '@/features/auth/components/org-selector-list';
import { resetTenantSessionCache } from '@/lib/query-client';
import { buildPermissionContext, can } from '@/permissions/permissions';
import { isCurrentSessionEpoch, useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';

interface SelectOrganizationLocationState {
  autoSelectError?: string;
}

function resolvePostSelectionDestination(safeRedirect: string | null): string {
  const nextCtx = buildPermissionContext(useAuthStore.getState());
  if (safeRedirect) {
    const resource = getResourceForPath(safeRedirect);
    if (resource === null || can(nextCtx, resource, 'read')) {
      return safeRedirect;
    }
  }
  return getDefaultRouteForSession(nextCtx);
}

export function SelectOrganizationPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const user = useAuthStore((state) => state.user);
  const organizations = useAuthStore((state) => state.organizations);

  const locationState = location.state as SelectOrganizationLocationState | null;
  const [errorMessage, setErrorMessage] = useState<string | null>(
    locationState?.autoSelectError ?? null,
  );
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const selectMutation = useMutation({
    mutationFn: async (organizationId: string) => {
      const capturedEpoch = useAuthStore.getState().sessionEpoch;
      const safeRedirect = sanitizeRedirectPath(searchParams.get('redirect'));

      const nextSession = await authApi.selectOrganization(organizationId);
      if (!isCurrentSessionEpoch(capturedEpoch)) {
        return;
      }

      await resetTenantSessionCache({
        queryClient,
        applySessionTransition: () => {
          useAuthStore.getState().setSession(nextSession);
          useUiStore.getState().setContextBanner(null);
        },
      });

      publishAuthEvent({
        type: 'SESSION_ESTABLISHED',
        userId: nextSession.user.id,
        activeOrganizationId:
          nextSession.activeOrganization?.id ?? organizationId,
        requiresOrganizationSelection: false,
      });

      navigate(resolvePostSelectionDestination(safeRedirect), {
        replace: true,
      });
    },
    onError: async (error: unknown) => {
      if (isApiError(error) && error.status === 401) {
        await resetTenantSessionCache({
          queryClient,
          applySessionTransition: () => {
            useAuthStore.getState().clearSession();
            useUiStore.getState().setContextBanner(null);
          },
        });
        publishAuthEvent({ type: 'SESSION_INVALIDATED' });
        navigate(ROUTE_PATHS.LOGIN, { replace: true });
        return;
      }

      if (isApiError(error) && error.status === 404) {
        setErrorMessage(
          error.message || 'La organización seleccionada ya no está disponible.',
        );
        try {
          const refreshed = await authApi.getOrganizations();
          useAuthStore.setState({ organizations: refreshed.organizations });
        } catch {
          // Si falla la recarga de organizaciones, se mantiene el mensaje de error visible
        }
        return;
      }

      if (isApiError(error)) {
        setErrorMessage(error.message);
        return;
      }

      setErrorMessage(
        'No pudimos seleccionar la organización. Intentá nuevamente.',
      );
    },
    onSettled: () => {
      setSelectedOrgId(null);
    },
  });

  const handleSelectOrganization = (organizationId: string) => {
    if (selectMutation.isPending || isLoggingOut) {
      return;
    }
    setErrorMessage(null);
    setSelectedOrgId(organizationId);
    selectMutation.mutate(organizationId);
  };

  const handleLogout = async () => {
    if (isLoggingOut || selectMutation.isPending) {
      return;
    }

    setIsLoggingOut(true);
    try {
      await authApi.logout();
    } catch {
      // Best-effort: el bloque finally garantiza limpieza local aunque falle la red o el lock
    } finally {
      await resetTenantSessionCache({
        queryClient,
        applySessionTransition: () => {
          useAuthStore.getState().clearSession();
          useUiStore.getState().setContextBanner(null);
        },
      });
      publishAuthEvent({ type: 'LOGOUT' });
      setIsLoggingOut(false);
      navigate(ROUTE_PATHS.LOGIN, { replace: true });
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-bg-canvas px-4 py-10">
      <div className="w-full max-w-lg space-y-6">
        <div className="flex items-center justify-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-[#2563eb] text-sm font-bold text-white shadow-xs">
            N
          </div>
          <span className="text-lg font-semibold tracking-tight text-text-primary">
            NexoIT
          </span>
        </div>

        <Card className="border-border bg-bg-surface shadow-sm">
          <CardHeader className="space-y-2 border-b border-border pb-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <CardTitle className="text-xl font-semibold text-text-primary">
                  Seleccioná una organización
                </CardTitle>
                <CardDescription className="text-sm text-text-secondary">
                  Elegí el entorno con el que querés trabajar en esta sesión.
                </CardDescription>
              </div>
            </div>

            {user ? (
              <div className="rounded-md bg-bg-subtle px-3 py-2 text-xs text-text-secondary">
                <span className="font-medium text-text-primary">
                  {user.fullName}
                </span>{' '}
                <span>({user.email})</span>
              </div>
            ) : null}
          </CardHeader>

          <CardContent className="space-y-4 pt-5">
            {errorMessage ? (
              <Alert variant="destructive">
                <AlertCircle className="size-4" aria-hidden="true" />
                <AlertDescription>{errorMessage}</AlertDescription>
              </Alert>
            ) : null}

            <OrgSelectorList
              organizations={organizations}
              selectedOrganizationId={selectedOrgId}
              isSelecting={selectMutation.isPending || isLoggingOut}
              onSelect={handleSelectOrganization}
            />
          </CardContent>

          <CardFooter className="flex items-center justify-between border-t border-border pt-4">
            <span className="text-xs text-text-secondary">
              Podés cambiar de organización luego desde la barra superior.
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isLoggingOut || selectMutation.isPending}
              onClick={() => void handleLogout()}
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              {isLoggingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
