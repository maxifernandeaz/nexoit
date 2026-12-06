import { FileQuestion } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-2 flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-md bg-status-neutral-bg text-status-neutral-text">
              <FileQuestion className="size-5" aria-hidden="true" />
            </div>
            <span className="font-code text-sm font-semibold text-status-neutral-text">
              HTTP 404
            </span>
          </div>
          <CardTitle>Página no encontrada</CardTitle>
          <CardDescription>
            La ruta solicitada no existe o fue movida dentro de la aplicación.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Button asChild>
            <Link to="/dashboard">Ir al dashboard</Link>
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
