import type * as React from 'react';
import { cn } from '@/lib/utils';

export type SelectProps = React.ComponentProps<'select'>;

/**
 * Estilizado nativo consistente con Input para filtros y formularios.
 */
export function Select({ className, children, ...props }: SelectProps) {
  return (
    <select
      data-slot="select"
      className={cn(
        'flex h-9 w-full rounded-md border border-input bg-bg-surface px-3 py-1 text-sm text-text-primary shadow-xs transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        'disabled:cursor-not-allowed disabled:bg-bg-subtle disabled:opacity-60',
        'aria-invalid:border-destructive aria-invalid:focus-visible:outline-destructive',
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}
