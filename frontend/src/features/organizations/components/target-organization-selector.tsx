import { useState } from 'react';
import { ChevronDownIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScopeBadge } from '@/components/layout/scope-badge';
import {
  TARGET_ORGANIZATIONS_PAGE_SIZE,
  useTargetOrganizationsList,
  type TargetOrganizationContext,
} from '../hooks/use-target-organizations';
import { TargetOrganizationPickerDialog } from './target-organization-picker-dialog';
import type { OrganizationStatus, OrganizationType } from '@/api/generated';

export type TargetOrganizationSelectorValue = Omit<
  TargetOrganizationContext,
  'status' | 'type' | 'slug'
> & {
  slug: string | null;
  type: OrganizationType | null;
  status: OrganizationStatus | null;
};

export interface TargetOrganizationSelectorProps {
  organization: TargetOrganizationSelectorValue | null;
  canSelect: boolean;
  isResolving?: boolean;
  onSelect: (organization: TargetOrganizationContext) => void;
  typeFilter?: OrganizationType;
  emptyLabel?: string;
  autoSelectSingle?: boolean;
  label?: string | null;
}

function OrganizationSummary({
  organization,
}: {
  organization: TargetOrganizationSelectorValue;
}) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="text-text-primary truncate text-sm font-medium">
        {organization.name}
      </span>
      {organization.type ? <ScopeBadge scope={organization.type} /> : null}
      {organization.status !== null && (
        <Badge
          variant={organization.status === 'ACTIVE' ? 'active' : 'warning'}
        >
          {organization.status === 'ACTIVE' ? 'Activa' : 'Suspendida'}
        </Badge>
      )}
    </span>
  );
}

export function TargetOrganizationSelector({
  organization,
  canSelect,
  isResolving = false,
  onSelect,
  typeFilter,
  emptyLabel,
  autoSelectSingle = true,
  label = 'Organización objetivo',
}: TargetOrganizationSelectorProps) {
  const [pickerOpen, setPickerOpen] = useState(false);

  const initialQuery = useTargetOrganizationsList(
    { page: 1, limit: TARGET_ORGANIZATIONS_PAGE_SIZE },
    canSelect,
  );

  const total = initialQuery.data?.meta.total ?? 0;
  const items = initialQuery.data?.items ?? [];
  const filteredCount = typeFilter
    ? items.filter((i) => i.type === typeFilter).length
    : total;
  const isStatic =
    !canSelect ||
    (autoSelectSingle && initialQuery.isSuccess && filteredCount <= 1);

  const fallbackLabel = isResolving
    ? 'Resolviendo organización...'
    : (emptyLabel ?? 'Sin organización seleccionada');

  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <span className="text-text-secondary text-xs font-medium">
          {label}
        </span>
      ) : null}

      {isStatic ? (
        <div
          className="border-border bg-bg-subtle flex min-h-9 items-center rounded-md border px-3 py-1.5"
          data-testid="target-organization-static"
        >
          {organization ? (
            <OrganizationSummary organization={organization} />
          ) : (
            <span className="text-text-secondary text-sm">{fallbackLabel}</span>
          )}
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          aria-haspopup="dialog"
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen(true)}
          className="h-auto min-h-9 justify-between py-1.5 text-left"
        >
          {organization ? (
            <OrganizationSummary organization={organization} />
          ) : (
            <span className="text-text-secondary text-sm">{fallbackLabel}</span>
          )}
          <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
        </Button>
      )}

      {canSelect && (
        <TargetOrganizationPickerDialog
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          selectedOrganizationId={organization?.id ?? null}
          onSelect={onSelect}
          typeFilter={typeFilter}
          emptyLabel={emptyLabel}
        />
      )}
    </div>
  );
}