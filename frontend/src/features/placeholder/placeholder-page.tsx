import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

interface PlaceholderPageProps {
  title: string;
  description: string;
  routePath: string;
}

export function PlaceholderPage({
  title,
  description,
  routePath,
}: PlaceholderPageProps) {
  return (
    <section aria-labelledby="placeholder-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1
            id="placeholder-heading"
            className="text-2xl font-semibold tracking-tight text-text-primary"
          >
            {title}
          </h1>
          <p className="text-sm text-text-secondary">{description}</p>
        </div>
        <Badge variant="neutral" className="font-code">
          {routePath}
        </Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Módulo en construcción</CardTitle>
          <CardDescription>
            Esta ruta forma parte del scaffolding visual de navegación de SPEC
            11. Su funcionalidad operativa se implementará en las próximas
            especificaciones.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-text-secondary">
            Ruta activa:{' '}
            <code className="font-code rounded bg-bg-subtle px-1.5 py-0.5 text-text-primary">
              {routePath}
            </code>
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
