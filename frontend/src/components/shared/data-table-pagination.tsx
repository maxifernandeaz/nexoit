import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface DataTablePaginationProps {
  page: number;
  totalPages: number;
  total: number;
  singularLabel: string;
  pluralLabel: string;
  onPageChange: (nextPage: number) => void;
  className?: string;
}

/**
 * Pie de paginación uniforme para tablas operativas.
 */
export function DataTablePagination({
  page,
  totalPages,
  total,
  singularLabel,
  pluralLabel,
  onPageChange,
  className,
}: DataTablePaginationProps) {
  const safeTotalPages = Math.max(totalPages, 1);
  const itemLabel = total === 1 ? singularLabel : pluralLabel;

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-between gap-3 border-t border-border px-4 py-3 sm:flex-row',
        className,
      )}
    >
      <p className="text-xs text-text-secondary">
        Página {page} de {safeTotalPages} · {total} {itemLabel}
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeftIcon className="size-4" aria-hidden="true" />
          Anterior
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={totalPages === 0 || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Siguiente
          <ChevronRightIcon className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
