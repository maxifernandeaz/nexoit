import { describe, expect, it } from 'vitest';
import {
  getAssetSpecificationsByteSize,
  parseAssetSpecifications,
  SPECIFICATIONS_MAX_BYTES,
  SPECIFICATIONS_MAX_KEYS,
} from './asset-specifications';

describe('asset-specifications', () => {
  it('parsea un objeto plano válido y normaliza claves', () => {
    expect(
      parseAssetSpecifications({
        ' cpu ': 'Intel i7',
        ramGb: 16,
        encrypted: true,
        notes: null,
      }),
    ).toEqual({
      cpu: 'Intel i7',
      ramGb: 16,
      encrypted: true,
      notes: null,
    });
  });

  it('descarta claves inválidas, duplicadas, prohibidas y valores no planos', () => {
    expect(
      parseAssetSpecifications({
        '': 'x',
        __proto__: 'x',
        constructor: 'x',
        dup: 'a',
        ' dup ': 'b',
        nested: { a: 1 },
        list: ['a'],
        bad: Number.POSITIVE_INFINITY,
        ok: 'sí',
      }),
    ).toEqual({ dup: 'a', ok: 'sí' });
  });

  it('retorna null para entradas no objeto, vacías o inválidas completas', () => {
    expect(parseAssetSpecifications(null)).toBeNull();
    expect(parseAssetSpecifications([])).toBeNull();
    expect(parseAssetSpecifications('x')).toBeNull();
    expect(parseAssetSpecifications({})).toBeNull();
    expect(parseAssetSpecifications({ nested: { a: 1 } })).toBeNull();
  });

  it('retorna null cuando excede 30 claves', () => {
    const input: Record<string, string> = {};
    for (let i = 0; i < SPECIFICATIONS_MAX_KEYS + 1; i += 1) {
      input[`k${i}`] = 'v';
    }
    expect(parseAssetSpecifications(input)).toBeNull();
  });

  it('retorna null cuando excede 8 KB', () => {
    const input = { big: 'a'.repeat(SPECIFICATIONS_MAX_BYTES) };
    expect(getAssetSpecificationsByteSize(input)).toBeGreaterThan(
      SPECIFICATIONS_MAX_BYTES,
    );
    expect(parseAssetSpecifications(input)).toBeNull();
  });
});
