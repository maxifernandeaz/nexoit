import { AlertCircle, AlertTriangle, Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ContextBannerState } from '@/stores/ui.store';

interface ContextBannerProps {
  banner: ContextBannerState | null;
}

const BANNER_STYLES: Record<
  ContextBannerState['variant'],
  { container: string; icon: typeof AlertTriangle; role: 'alert' | 'status' }
> = {
  danger: {
    container:
      'border-status-danger-border bg-status-danger-bg text-status-danger-text',
    icon: AlertCircle,
    role: 'alert',
  },
  warning: {
    container:
      'border-status-warning-border bg-status-warning-bg text-status-warning-text',
    icon: AlertTriangle,
    role: 'status',
  },
  info: {
    container: 'border-border-default bg-bg-subtle text-text-primary',
    icon: Info,
    role: 'status',
  },
};

export function ContextBanner({ banner }: ContextBannerProps) {
  if (!banner) {
    return null;
  }

  const style = BANNER_STYLES[banner.variant];
  const Icon = style.icon;

  return (
    <div
      role={style.role}
      aria-live={style.role === 'alert' ? 'assertive' : 'polite'}
      className={cn(
        'flex items-start gap-3 border-b px-4 py-2.5 text-sm',
        style.container,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{banner.title}</p>
        {banner.description ? (
          <p className="mt-0.5 text-xs opacity-90">{banner.description}</p>
        ) : null}
      </div>
    </div>
  );
}
