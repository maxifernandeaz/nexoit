import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface PageHeaderProps {
  title: string;
  description?: string;
  headingId?: string;
  actions?: ReactNode;
  className?: string;
}

/**
 * Encabezado estándar de página para todos los módulos del AppShell.
 */
export function PageHeader({
  title,
  description,
  headingId,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between',
        className,
      )}
    >
      <div className="space-y-1">
        <h1
          id={headingId}
          className="text-2xl font-semibold tracking-tight text-text-primary"
        >
          {title}
        </h1>
        {description ? (
          <p className="text-sm text-text-secondary">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}
