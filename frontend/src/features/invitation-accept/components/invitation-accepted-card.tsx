import { CheckCircle2, Loader2 } from 'lucide-react';
import { Link } from 'react-router';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useLogout } from '@/features/auth/hooks/use-logout';
import { useAuthStore } from '@/stores/auth.store';

export interface InvitationAcceptedCardProps {
  organizationName: string;
}

export function InvitationAcceptedCard({
  organizationName,
}: InvitationAcceptedCardProps) {
  const authStatus = useAuthStore((state) => state.status);
  const { logout, isLoggingOut } = useLogout();
  const hasOpenSession =
    authStatus === 'authenticated' || authStatus === 'pending_organization';

  return (
    <div className="space-y-5">
      <Alert>
        <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />
        <AlertTitle>Invitación aceptada</AlertTitle>
        <AlertDescription>
          Tu acceso a <strong>{organizationName}</strong> quedó confirmado.
          Iniciá sesión para continuar.
        </AlertDescription>
      </Alert>

      {hasOpenSession ? (
        <Button
          type="button"
          className="w-full"
          disabled={isLoggingOut}
          onClick={() => {
            void logout();
          }}
        >
          {isLoggingOut ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Cerrando sesión...
            </>
          ) : (
            'Cerrar sesión e iniciar sesión nuevamente'
          )}
        </Button>
      ) : (
        <Button asChild className="w-full">
          <Link to={ROUTE_PATHS.LOGIN}>Ir a iniciar sesión</Link>
        </Button>
      )}
    </div>
  );
}
