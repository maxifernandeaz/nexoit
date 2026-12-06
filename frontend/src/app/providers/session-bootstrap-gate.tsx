import type { ReactNode } from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useBootstrapSession } from '@/features/auth/hooks/use-bootstrap-session';

interface SessionBootstrapGateProps {
  children: ReactNode;
}

export function SessionBootstrapGate({ children }: SessionBootstrapGateProps) {
  const { status, bootstrapError, isRetrying, retry } = useBootstrapSession();

  if (status === 'unknown') {
    if (bootstrapError !== null) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-bg-canvas px-4">
          <div className="w-full max-w-md space-y-4 rounded-xl border border-border bg-bg-surface p-6 shadow-xs">
            <div className="flex items-center gap-2">
              <span className="text-lg font-bold tracking-tight text-text-primary">
                NexoIT
              </span>
            </div>

            <Alert variant="destructive">
              <AlertCircle className="size-4" aria-hidden="true" />
              <AlertTitle>No pudimos verificar tu sesión</AlertTitle>
              <AlertDescription>{bootstrapError.message}</AlertDescription>
            </Alert>

            <div className="flex justify-end">
              <Button
                type="button"
                onClick={retry}
                disabled={isRetrying}
                className="w-full sm:w-auto"
              >
                <RefreshCw
                  className={isRetrying ? 'size-4 animate-spin' : 'size-4'}
                  aria-hidden="true"
                />
                {isRetrying ? 'Reintentando...' : 'Reintentar'}
              </Button>
            </div>
          </div>
        </main>
      );
    }

    return (
      <main className="flex min-h-screen items-center justify-center bg-bg-canvas px-4">
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center gap-3 text-center"
        >
          <Loader2
            className="size-8 animate-spin text-ring"
            aria-hidden="true"
          />
          <p className="text-sm font-medium text-text-secondary">
            Verificando sesión...
          </p>
        </div>
      </main>
    );
  }

  return <>{children}</>;
}
