import { describe, expect, it } from 'vitest';
import {
  buildAssetUpdatePayload,
  createAssetSchema,
  hasAssetChanges,
  updateAssetSchema,
  type NormalizedAssetValues,
} from './asset-schema';

function baseValues(
  overrides: Partial<NormalizedAssetValues> = {},
): NormalizedAssetValues {
  return {
    name: 'Notebook HP',
    assetTag: 'NB-001',
    category: 'LAPTOP',
    status: 'ACTIVE',
    assignedUserId: null,
    brand: 'HP',
    model: 'ProBook',
    serialNumber: 'SN-1',
    location: 'Oficina',
    notes: 'Nota',
    specifications: { ramGb: 16 },
    ...overrides,
  };
}

describe('asset-schema', () => {
  it('normaliza campos en creación y aplica defaults de nulidad', () => {
    const parsed = createAssetSchema.parse({
      name: '  Notebook HP  ',
      assetTag: '  nb-001  ',
      category: 'LAPTOP',
      status: 'ACTIVE',
      assignedUserId: '',
      brand: '  HP  ',
      model: '  ProBook  ',
      serialNumber: '  SN-1  ',
      location: '  Oficina  ',
      notes: '  Nota  ',
      specifications: { cpu: 'i7' },
    });

    expect(parsed).toMatchObject({
      name: 'Notebook HP',
      assetTag: 'NB-001',
      assignedUserId: null,
      brand: 'HP',
      model: 'ProBook',
      serialNumber: 'SN-1',
      location: 'Oficina',
      notes: 'Nota',
      specifications: { cpu: 'i7' },
    });
  });

  it('rechaza creación con estado RETIRED', () => {
    const result = createAssetSchema.safeParse({
      name: 'Notebook HP',
      assetTag: null,
      category: 'LAPTOP',
      status: 'RETIRED',
      assignedUserId: null,
      brand: null,
      model: null,
      serialNumber: null,
      location: null,
      notes: null,
      specifications: null,
    });

    expect(result.success).toBe(false);
  });

  it('rechaza responsable cuando el estado es IN_STOCK o RETIRED', () => {
    const inStock = updateAssetSchema.safeParse({
      ...baseValues(),
      status: 'IN_STOCK',
      assignedUserId: '11111111-1111-4111-8111-111111111111',
    });
    expect(inStock.success).toBe(false);

    const retired = updateAssetSchema.safeParse({
      ...baseValues(),
      status: 'RETIRED',
      assignedUserId: '11111111-1111-4111-8111-111111111111',
    });
    expect(retired.success).toBe(false);
  });

  it('rechaza caracteres de control y límites de nombre/etiqueta', () => {
    expect(
      createAssetSchema.safeParse({
        ...baseValues(),
        name: 'A\u0001B',
        status: 'ACTIVE',
      }).success,
    ).toBe(false);

    expect(
      createAssetSchema.safeParse({
        ...baseValues(),
        name: 'A',
        status: 'ACTIVE',
      }).success,
    ).toBe(false);

    expect(
      createAssetSchema.safeParse({
        ...baseValues(),
        assetTag: 'X'.repeat(65),
        status: 'ACTIVE',
      }).success,
    ).toBe(false);
  });

  it('buildAssetUpdatePayload incluye solo cambios y detecta sin cambios', () => {
    const initial = baseValues();
    expect(
      hasAssetChanges(buildAssetUpdatePayload(initial, baseValues())),
    ).toBe(false);

    const next = baseValues({
      name: 'Notebook Dell',
      assetTag: null,
      status: 'IN_STOCK',
      assignedUserId: null,
      specifications: null,
      notes: null,
    });
    const payload = buildAssetUpdatePayload(initial, next);

    expect(payload).toEqual({
      name: 'Notebook Dell',
      assetTag: null,
      status: 'IN_STOCK',
      notes: null,
      specifications: null,
    });
    expect(hasAssetChanges(payload)).toBe(true);
  });
});
