import { Link } from 'react-router';
import type { ReactNode } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export interface DashboardBreakdownItem {
  key: string;
  label: string;
  count: number;
  barColorClass: string;
  href?: string;
}

interface DashboardBreakdownCardProps {
  title: string;
  description?: string;
  total: number;
  items: ReadonlyArray<DashboardBreakdownItem>;
  headerAction?: ReactNode;
  badges?: ReactNode;
  footer?: ReactNode;
  emptyMessage?: string;
  className?: string;
}

export function DashboardBreakdownCard({
  title,
  description,
  total,
  items,
  headerAction,
  badges,
  footer,
  emptyMessage = 'Sin registros en este ámbito.',
  className,
}: DashboardBreakdownCardProps) {
  return (
    <Card
      className={cn(
        'border-border/80 bg-card shadow-xs transition-shadow',
        className,
      )}
    >
      <CardContent className="flex h-full flex-col gap-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              {title}
            </h2>
            {description ? (
              <p className="text-xs text-muted-foreground">{description}</p>
            ) : null}
          </div>
          {headerAction ? <div className="shrink-0">{headerAction}</div> : null}
        </div>

        {badges ? <div className="flex flex-wrap gap-2">{badges}</div> : null}

        {total === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">{emptyMessage}</p>
        ) : (
          <div className="space-y-3">
            {items.map((item) => {
              const percentage =
                total > 0
                  ? Math.min(
                      100,
                      Math.max(0, Math.round((item.count / total) * 100)),
                    )
                  : 0;

              return (
                <div key={item.key} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    {item.href ? (
                      <Link
                        to={item.href}
                        className="font-medium text-foreground transition-colors hover:text-primary hover:underline"
                      >
                        {item.label}
                      </Link>
                    ) : (
                      <span className="font-medium text-foreground">
                        {item.label}
                      </span>
                    )}
                    <span className="tabular-nums text-muted-foreground">
                      <strong className="font-semibold text-foreground">
                        {item.count}
                      </strong>{' '}
                      <span className="text-xs">({percentage}%)</span>
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={item.label}
                    aria-valuemin={0}
                    aria-valuemax={total}
                    aria-valuenow={item.count}
                    className="h-2 w-full overflow-hidden rounded-full bg-muted"
                  >
                    <div
                      className={cn(
                        'h-full rounded-full transition-all duration-300',
                        item.barColorClass,
                      )}
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {footer ? (
          <div className="mt-auto border-t border-border/60 pt-3">{footer}</div>
        ) : null}
      </CardContent>
    </Card>
  );
}
