import type { ReactNode } from 'react';
import { XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface FilterToolbarProps {
  children: ReactNode;
  actions?: ReactNode;
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
  footer?: ReactNode;
  className?: string;
}

/**
 * Barra de filtros estandarizada sobre superficie card para listados operativos.
 */
export function FilterToolbar({
  children,
  actions,
  hasActiveFilters = false,
  onResetFilters,
  footer,
  className,
}: FilterToolbarProps) {
  return (
    <div
      className={cn(
        'space-y-3 rounded-lg border border-border bg-bg-surface p-4 shadow-xs',
        className,
      )}
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-1 flex-wrap items-end gap-3">
          {children}
          {hasActiveFilters && onResetFilters ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onResetFilters}
              className="h-9 text-text-secondary hover:text-text-primary"
            >
              <XIcon className="size-4" aria-hidden="true" />
              Limpiar filtros
            </Button>
          ) : null}
        </div>

        {actions ? (
          <div className="flex shrink-0 items-center gap-2">{actions}</div>
        ) : null}
      </div>

      {footer}
    </div>
  );
}
