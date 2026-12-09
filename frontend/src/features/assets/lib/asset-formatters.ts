import type { AssetCategory, AssetStatus } from '@/api/generated';
import {
  ASSET_CATEGORY_LABELS,
  ASSET_STATUS_LABELS,
} from '@/lib/asset-labels';

export type AssetStatusBadgeVariant = 'active' | 'warning' | 'neutral' | 'danger';

export function formatAssetCategory(category: AssetCategory): string {
  return ASSET_CATEGORY_LABELS[category];
}

export function formatAssetStatus(status: AssetStatus): string {
  return ASSET_STATUS_LABELS[status];
}

export function assetStatusBadgeVariant(
  status: AssetStatus,
): AssetStatusBadgeVariant {
  switch (status) {
    case 'ACTIVE':
      return 'active';
    case 'IN_STOCK':
      return 'neutral';
    case 'IN_MAINTENANCE':
      return 'warning';
    case 'RETIRED':
      return 'danger';
  }
}

export function formatAssetDate(value: string | null | undefined): string {
  if (!value) {
    return '—';
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return '—';
  }

  return new Intl.DateTimeFormat('es', { dateStyle: 'medium' }).format(parsed);
}
