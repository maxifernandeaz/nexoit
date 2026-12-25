import { Link } from 'react-router';
import { ArrowRightIcon } from 'lucide-react';
import type {
  AssetCategory,
  AssetStatus,
  DashboardAssetsSummary,
} from '@/api/generated';
import { Badge } from '@/components/ui/badge';
import { ASSET_CATEGORY_LABELS, ASSET_STATUS_LABELS } from '@/lib/asset-labels';
import { buildAssetsLink } from '../lib/dashboard-links';
import {
  DashboardBreakdownCard,
  type DashboardBreakdownItem,
} from './dashboard-breakdown-card';

interface DashboardAssetsSectionProps {
  assets: DashboardAssetsSummary;
  organizationId: string | null;
}

const STATUS_BAR_COLORS: Record<AssetStatus, string> = {
  ACTIVE: 'bg-emerald-500',
  IN_STOCK: 'bg-blue-500',
  IN_MAINTENANCE: 'bg-amber-500',
  RETIRED: 'bg-slate-400',
};

const ASSET_STATUS_ORDER: AssetStatus[] = [
  'ACTIVE',
  'IN_STOCK',
  'IN_MAINTENANCE',
  'RETIRED',
];

const ASSET_CATEGORY_ORDER: AssetCategory[] = [
  'WORKSTATION',
  'LAPTOP',
  'SERVER',
  'NETWORK',
  'PRINTER',
  'PERIPHERAL',
  'MOBILE',
  'OTHER',
];

export function DashboardAssetsSection({
  assets,
  organizationId,
}: DashboardAssetsSectionProps) {
  const items: DashboardBreakdownItem[] = ASSET_STATUS_ORDER.map((status) => ({
    key: status,
    label: ASSET_STATUS_LABELS[status],
    count: assets.byStatus[status],
    barColorClass: STATUS_BAR_COLORS[status],
    href: buildAssetsLink({ organizationId, status }),
  }));

  return (
    <DashboardBreakdownCard
      title="Inventario de activos"
      description="Distribución por estado operativo y categoría"
      total={assets.total}
      items={items}
      headerAction={
        <Link
          to={buildAssetsLink({ organizationId })}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          Ver todos
          <ArrowRightIcon className="size-3.5" aria-hidden="true" />
        </Link>
      }
      badges={
        <>
          <Badge variant="secondary">Total: {assets.total}</Badge>
          <Link
            to={buildAssetsLink({ organizationId, assignment: 'UNASSIGNED' })}
          >
            <Badge
              variant="outline"
              className="border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
            >
              Sin asignar: {assets.unassigned}
            </Badge>
          </Link>
        </>
      }
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Categorías:
          </span>
          {ASSET_CATEGORY_ORDER.map((category) => (
            <Badge key={category} variant="outline" className="text-xs">
              {ASSET_CATEGORY_LABELS[category]}: {assets.byCategory[category]}
            </Badge>
          ))}
        </div>
      }
      emptyMessage="No hay activos registrados en este ámbito."
    />
  );
}
