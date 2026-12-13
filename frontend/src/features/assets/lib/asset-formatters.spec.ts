import { describe, expect, it } from 'vitest';
import {
  assetStatusBadgeVariant,
  formatAssetCategory,
  formatAssetDate,
  formatAssetStatus,
} from './asset-formatters';

describe('asset-formatters', () => {
  it('formatea categorías y estados según etiquetas en español', () => {
    expect(formatAssetCategory('WORKSTATION')).toBe('Estación de trabajo');
    expect(formatAssetCategory('LAPTOP')).toBe('Portátil');
    expect(formatAssetStatus('ACTIVE')).toBe('Activo');
    expect(formatAssetStatus('IN_MAINTENANCE')).toBe('En mantenimiento');
    expect(formatAssetStatus('RETIRED')).toBe('Retirado');
  });

  it('mapea estados a variantes de badge', () => {
    expect(assetStatusBadgeVariant('ACTIVE')).toBe('active');
    expect(assetStatusBadgeVariant('IN_STOCK')).toBe('neutral');
    expect(assetStatusBadgeVariant('IN_MAINTENANCE')).toBe('warning');
    expect(assetStatusBadgeVariant('RETIRED')).toBe('danger');
  });

  it('formatea fechas válidas y devuelve guion para valores ausentes o inválidos', () => {
    const formatted = formatAssetDate('2026-12-08T12:00:00.000Z');
    expect(formatted).not.toBe('—');
    expect(formatted.length).toBeGreaterThan(0);

    expect(formatAssetDate(null)).toBe('—');
    expect(formatAssetDate(undefined)).toBe('—');
    expect(formatAssetDate('')).toBe('—');
    expect(formatAssetDate('no-es-fecha')).toBe('—');
  });
});
