import type { AssetCategory, AssetStatus } from '@/api/generated';

export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  WORKSTATION: 'Estación de trabajo',
  LAPTOP: 'Portátil',
  SERVER: 'Servidor',
  NETWORK: 'Red',
  PRINTER: 'Impresora',
  PERIPHERAL: 'Periférico',
  MOBILE: 'Móvil',
  OTHER: 'Otro',
};

export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = {
  ACTIVE: 'Activo',
  IN_STOCK: 'En stock',
  IN_MAINTENANCE: 'En mantenimiento',
  RETIRED: 'Retirado',
};
