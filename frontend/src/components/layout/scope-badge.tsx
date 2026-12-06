import { Badge, type BadgeProps } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { TenantScope } from '@/permissions/permissions';

interface ScopeBadgeProps {
  scope: TenantScope;
  className?: string;
}

const SCOPE_CONFIG: Record<
  TenantScope,
  { label: string; variant: BadgeProps['variant'] }
> = {
  PLATFORM: {
    label: 'Plataforma',
    variant: 'warning',
  },
  MSP: {
    label: 'MSP',
    variant: 'active',
  },
  CLIENT: {
    label: 'Cliente',
    variant: 'neutral',
  },
  NONE: {
    label: 'Sin ámbito',
    variant: 'outline',
  },
};

export function ScopeBadge({ scope, className }: ScopeBadgeProps) {
  const config = SCOPE_CONFIG[scope];

  return (
    <Badge
      variant={config.variant}
      data-scope={scope}
      className={cn('font-semibold tracking-wide', className)}
    >
      {config.label}
    </Badge>
  );
}
