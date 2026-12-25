import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { AssetCategory, AssetStatus } from '../../database/entities/enums.js';
import {
  areSpecificationsEqual,
  assertValidStatusTransition,
  computeAssetUpdateDiff,
  normalizeAssetTag,
  normalizeOptionalText,
  normalizeRequiredText,
  normalizeSearchTerm,
  resolveCreateStatusAndAssignment,
  resolveUpdateStatusAndAssignment,
  validateAndNormalizeSpecifications,
  type AssetUpdateSnapshot,
} from './inventory-rules.js';

describe('inventory-rules', () => {
  describe('normalización de campos textuales', () => {
    it('normalizeRequiredText elimina espacios extremos', () => {
      expect(normalizeRequiredText('  Laptop Dell  ')).toBe('Laptop Dell');
    });

    it('normalizeOptionalText convierte vacío o solo espacios a null y preserva undefined/null', () => {
      expect(normalizeOptionalText(undefined)).toBeUndefined();
      expect(normalizeOptionalText(null)).toBeNull();
      expect(normalizeOptionalText('')).toBeNull();
      expect(normalizeOptionalText('   \t ')).toBeNull();
      expect(normalizeOptionalText('  SN-123  ')).toBe('SN-123');
    });

    it('normalizeAssetTag aplica trim().toUpperCase() y normaliza vacío a null', () => {
      expect(normalizeAssetTag(undefined)).toBeUndefined();
      expect(normalizeAssetTag(null)).toBeNull();
      expect(normalizeAssetTag('   ')).toBeNull();
      expect(normalizeAssetTag(' nb-001 ')).toBe('NB-001');
    });

    it('normalizeSearchTerm convierte vacío o solo espacios a undefined', () => {
      expect(normalizeSearchTerm(undefined)).toBeUndefined();
      expect(normalizeSearchTerm('')).toBeUndefined();
      expect(normalizeSearchTerm('   ')).toBeUndefined();
      expect(normalizeSearchTerm('  Latitude 5540  ')).toBe('Latitude 5540');
    });
  });

  describe('validateAndNormalizeSpecifications', () => {
    it('permite undefined, null y objetos planos con tipos escalares válidos y recorta claves', () => {
      expect(validateAndNormalizeSpecifications(undefined)).toBeUndefined();
      expect(validateAndNormalizeSpecifications(null)).toBeNull();

      const nullProto = Object.create(null) as Record<string, unknown>;
      nullProto[' cpu '] = 'i7';
      nullProto.ramGb = 32;
      nullProto.encrypted = true;
      nullProto.notes = null;

      expect(validateAndNormalizeSpecifications(nullProto)).toEqual({
        cpu: 'i7',
        ramGb: 32,
        encrypted: true,
        notes: null,
      });
    });

    it('permite exactamente 30 claves y rechaza 31 claves', () => {
      const exact30: Record<string, number> = {};
      for (let i = 1; i <= 30; i += 1) {
        exact30[`k${i}`] = i;
      }
      expect(
        Object.keys(validateAndNormalizeSpecifications(exact30)!),
      ).toHaveLength(30);

      const over30: Record<string, number> = { ...exact30, k31: 31 };
      expect(() => validateAndNormalizeSpecifications(over30)).toThrow(
        BadRequestException,
      );
    });

    it('permite hasta 8192 bytes UTF-8 serializados y rechaza si supera 8192 bytes', () => {
      // Construimos 20 claves con strings de ~390 bytes cada una (~8000 bytes)
      const withinLimit: Record<string, string> = {};
      for (let i = 0; i < 18; i += 1) {
        withinLimit[`key_${i}`] = 'a'.repeat(400);
      }
      const normalized = validateAndNormalizeSpecifications(withinLimit);
      expect(
        Buffer.byteLength(JSON.stringify(normalized), 'utf8'),
      ).toBeLessThanOrEqual(8192);

      // Superar 8192 bytes con 20 claves * 450 bytes > 9000 bytes
      const overLimit: Record<string, string> = {};
      for (let i = 0; i < 20; i += 1) {
        overLimit[`key_${i}`] = 'a'.repeat(450);
      }
      expect(() => validateAndNormalizeSpecifications(overLimit)).toThrow(
        BadRequestException,
      );
    });

    it('rechaza arreglos, primitivos y prototipos personalizados', () => {
      class CustomSpec {
        ram = 16;
      }
      expect(() => validateAndNormalizeSpecifications([])).toThrow(
        BadRequestException,
      );
      expect(() => validateAndNormalizeSpecifications('text')).toThrow(
        BadRequestException,
      );
      expect(() => validateAndNormalizeSpecifications(123)).toThrow(
        BadRequestException,
      );
      expect(() =>
        validateAndNormalizeSpecifications(new CustomSpec()),
      ).toThrow(BadRequestException);
    });

    it('rechaza objetos anidados, arreglos como valores, números no finitos y strings inválidos', () => {
      expect(() =>
        validateAndNormalizeSpecifications({ nested: { a: 1 } }),
      ).toThrow(BadRequestException);
      expect(() =>
        validateAndNormalizeSpecifications({ tags: ['a', 'b'] }),
      ).toThrow(BadRequestException);
      expect(() =>
        validateAndNormalizeSpecifications({ speed: Number.NaN }),
      ).toThrow(BadRequestException);
      expect(() =>
        validateAndNormalizeSpecifications({ speed: Number.POSITIVE_INFINITY }),
      ).toThrow(BadRequestException);
      expect(() =>
        validateAndNormalizeSpecifications({ long: 'x'.repeat(501) }),
      ).toThrow(BadRequestException);
      expect(() =>
        validateAndNormalizeSpecifications({ ctrl: 'abc\n' }),
      ).toThrow(BadRequestException);
    });

    it('rechaza claves prohibidas de prototipo, duplicadas tras trim, vacías o con caracteres de control', () => {
      const protoPayload = JSON.parse('{"__proto__":"polluted"}') as unknown;
      expect(() => validateAndNormalizeSpecifications(protoPayload)).toThrow(
        BadRequestException,
      );
      expect(() =>
        validateAndNormalizeSpecifications({ constructor: 'x' }),
      ).toThrow(BadRequestException);
      expect(() =>
        validateAndNormalizeSpecifications({ prototype: 'x' }),
      ).toThrow(BadRequestException);
      expect(() =>
        validateAndNormalizeSpecifications({ ' constructor ': 'x' }),
      ).toThrow(BadRequestException);
      expect(() =>
        validateAndNormalizeSpecifications({ ram: '16GB', ' ram ': '32GB' }),
      ).toThrow(BadRequestException);
      expect(() => validateAndNormalizeSpecifications({ '   ': 'v' })).toThrow(
        BadRequestException,
      );
      expect(() =>
        validateAndNormalizeSpecifications({ ['k'.repeat(65)]: 'v' }),
      ).toThrow(BadRequestException);
      expect(() =>
        validateAndNormalizeSpecifications({ 'bad\tkey': 'v' }),
      ).toThrow(BadRequestException);
    });
  });

  describe('transiciones de estado y consistencia status ↔ assignedUserId', () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const otherUserId = '22222222-2222-4222-8222-222222222222';

    it('assertValidStatusTransition impide salir de RETIRED con ConflictException', () => {
      expect(() =>
        assertValidStatusTransition(AssetStatus.RETIRED, undefined),
      ).not.toThrow();
      expect(() =>
        assertValidStatusTransition(AssetStatus.RETIRED, AssetStatus.RETIRED),
      ).not.toThrow();

      for (const next of [
        AssetStatus.ACTIVE,
        AssetStatus.IN_STOCK,
        AssetStatus.IN_MAINTENANCE,
      ]) {
        expect(() =>
          assertValidStatusTransition(AssetStatus.RETIRED, next),
        ).toThrow(ConflictException);
      }
    });

    it('resolveCreateStatusAndAssignment exige assignedUserId nulo en IN_STOCK y RETIRED', () => {
      expect(resolveCreateStatusAndAssignment(undefined, undefined)).toEqual({
        status: AssetStatus.ACTIVE,
        assignedUserId: null,
      });
      expect(
        resolveCreateStatusAndAssignment(AssetStatus.IN_MAINTENANCE, userId),
      ).toEqual({
        status: AssetStatus.IN_MAINTENANCE,
        assignedUserId: userId,
      });
      expect(() =>
        resolveCreateStatusAndAssignment(AssetStatus.IN_STOCK, userId),
      ).toThrow(BadRequestException);
      expect(() =>
        resolveCreateStatusAndAssignment(AssetStatus.RETIRED, userId),
      ).toThrow(BadRequestException);
    });

    it('resolveUpdateStatusAndAssignment auto-desasigna en IN_STOCK/RETIRED si se omite o envía null, y rechaza UUID no nulo', () => {
      expect(
        resolveUpdateStatusAndAssignment(
          AssetStatus.ACTIVE,
          userId,
          AssetStatus.IN_STOCK,
          undefined,
        ),
      ).toEqual({
        status: AssetStatus.IN_STOCK,
        assignedUserId: null,
      });

      expect(
        resolveUpdateStatusAndAssignment(
          AssetStatus.IN_MAINTENANCE,
          userId,
          AssetStatus.RETIRED,
          null,
        ),
      ).toEqual({
        status: AssetStatus.RETIRED,
        assignedUserId: null,
      });

      expect(() =>
        resolveUpdateStatusAndAssignment(
          AssetStatus.ACTIVE,
          userId,
          AssetStatus.IN_STOCK,
          otherUserId,
        ),
      ).toThrow(BadRequestException);

      expect(
        resolveUpdateStatusAndAssignment(
          AssetStatus.ACTIVE,
          userId,
          AssetStatus.IN_MAINTENANCE,
          undefined,
        ),
      ).toEqual({
        status: AssetStatus.IN_MAINTENANCE,
        assignedUserId: userId,
      });
    });
  });

  describe('computeAssetUpdateDiff y detección no-op', () => {
    const userA = '11111111-1111-4111-8111-111111111111';
    const userB = '22222222-2222-4222-8222-222222222222';

    const baseSnapshot: AssetUpdateSnapshot = {
      name: 'Laptop Dell',
      assetTag: 'NB-001',
      category: AssetCategory.LAPTOP,
      brand: 'Dell',
      model: 'Latitude 5540',
      serialNumber: 'SN-123',
      location: 'Piso 2',
      notes: 'Equipo asignado',
      specifications: { ram: '16GB', ssd: 512 },
      status: AssetStatus.ACTIVE,
      assignedUserId: userA,
    };

    it('detecta no-op cuando todos los valores (incluido specifications con distinto orden de claves) son equivalentes', () => {
      expect(
        areSpecificationsEqual(
          { ram: '16GB', ssd: 512 },
          { ssd: 512, ram: '16GB' },
        ),
      ).toBe(true);

      const diff = computeAssetUpdateDiff(
        baseSnapshot,
        {
          ...baseSnapshot,
          specifications: { ssd: 512, ram: '16GB' },
        },
        undefined,
      );

      expect(diff).toEqual({
        isNoOp: true,
        changedFields: [],
        statusChanged: false,
        assigned: false,
        unassigned: false,
        unassignReason: null,
      });
    });

    it('calcula cambios combinados con manual_unassign y status_transition correctamente', () => {
      const manualUnassignDiff = computeAssetUpdateDiff(
        baseSnapshot,
        {
          ...baseSnapshot,
          name: 'Laptop Dell Pro',
          specifications: { ram: '32GB', ssd: 512 },
          assignedUserId: null,
        },
        null,
      );

      expect(manualUnassignDiff).toEqual({
        isNoOp: false,
        changedFields: ['name', 'specifications'],
        statusChanged: false,
        assigned: false,
        unassigned: true,
        unassignReason: 'manual_unassign',
      });

      const statusTransitionUnassignDiff = computeAssetUpdateDiff(
        baseSnapshot,
        {
          ...baseSnapshot,
          status: AssetStatus.IN_STOCK,
          assignedUserId: null,
        },
        undefined,
      );

      expect(statusTransitionUnassignDiff).toEqual({
        isNoOp: false,
        changedFields: [],
        statusChanged: true,
        assigned: false,
        unassigned: true,
        unassignReason: 'status_transition',
      });

      const reassignDiff = computeAssetUpdateDiff(
        baseSnapshot,
        {
          ...baseSnapshot,
          assignedUserId: userB,
        },
        userB,
      );

      expect(reassignDiff).toEqual({
        isNoOp: false,
        changedFields: [],
        statusChanged: false,
        assigned: true,
        unassigned: false,
        unassignReason: null,
      });
    });
  });
});
