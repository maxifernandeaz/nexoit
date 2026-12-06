import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

interface ErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
  };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error(
        'ErrorBoundary capturó un error de renderizado:',
        error,
        errorInfo,
      );
    }
  }

  private handleReset = (): void => {
    this.setState({ hasError: false });
    this.props.onReset?.();
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[50vh] items-center justify-center p-4">
          <Card className="w-full max-w-md border-status-danger-border/40">
            <CardHeader>
              <div className="mb-2 flex size-10 items-center justify-center rounded-md bg-status-danger-bg text-status-danger-text">
                <AlertTriangle className="size-5" aria-hidden="true" />
              </div>
              <CardTitle>Ocurrió un error inesperado</CardTitle>
              <CardDescription>
                No se pudo renderizar esta vista correctamente. Puedes intentar
                recargar la sección sin perder tu sesión.
              </CardDescription>
            </CardHeader>
            <CardContent />
            <CardFooter className="flex gap-2">
              <Button type="button" onClick={this.handleReset}>
                Reintentar
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  window.location.assign('/dashboard');
                }}
              >
                Ir al inicio
              </Button>
            </CardFooter>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}
