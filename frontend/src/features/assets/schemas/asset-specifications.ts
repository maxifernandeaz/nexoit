import { z } from 'zod';

export type AssetSpecificationValue = string | number | boolean | null;
export type AssetSpecifications = Record<string, AssetSpecificationValue>;

export const SPECIFICATIONS_MAX_KEYS = 30;
export const SPECIFICATIONS_MAX_BYTES = 8192;
export const SPECIFICATION_KEY_MAX = 64;
export const SPECIFICATION_STRING_MAX = 500;

export const FORBIDDEN_SPECIFICATION_KEYS = [
  '__proto__',
  'constructor',
  'prototype',
] as const;

const CONTROL_CHARACTERS_REGEX = /\p{Cc}/u;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isForbiddenSpecificationKey(key: string): boolean {
  return (FORBIDDEN_SPECIFICATION_KEYS as readonly string[]).includes(key);
}

export function getAssetSpecificationsByteSize(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

export function isValidSpecificationKey(key: string): boolean {
  const trimmed = key.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= SPECIFICATION_KEY_MAX &&
    !CONTROL_CHARACTERS_REGEX.test(trimmed) &&
    !isForbiddenSpecificationKey(trimmed)
  );
}

export function isValidSpecificationStringValue(value: string): boolean {
  return (
    value.length <= SPECIFICATION_STRING_MAX &&
    !CONTROL_CHARACTERS_REGEX.test(value)
  );
}

export function parseAssetSpecifications(
  input: unknown,
): AssetSpecifications | null {
  if (!isPlainObject(input)) {
    return null;
  }

  const entries = Object.entries(input);
  if (entries.length === 0) {
    return null;
  }

  const result: AssetSpecifications = {};

  for (const [rawKey, rawValue] of entries) {
    const key = rawKey.trim();
    if (!isValidSpecificationKey(key)) {
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(result, key)) {
      continue;
    }

    if (typeof rawValue === 'string') {
      if (!isValidSpecificationStringValue(rawValue)) {
        continue;
      }
      result[key] = rawValue;
      continue;
    }

    if (typeof rawValue === 'number') {
      if (!Number.isFinite(rawValue)) {
        continue;
      }
      result[key] = rawValue;
      continue;
    }

    if (typeof rawValue === 'boolean' || rawValue === null) {
      result[key] = rawValue;
      continue;
    }

    // Objetos anidados y arrays se descartan.
  }

  const keys = Object.keys(result);
  if (keys.length === 0 || keys.length > SPECIFICATIONS_MAX_KEYS) {
    return keys.length === 0 ? null : null;
  }

  if (getAssetSpecificationsByteSize(result) > SPECIFICATIONS_MAX_BYTES) {
    return null;
  }

  return result;
}

export const assetSpecificationsSchema = z.custom<AssetSpecifications>(
  (value) => {
    if (!isPlainObject(value)) {
      return false;
    }

    const entries = Object.entries(value);
    if (entries.length > SPECIFICATIONS_MAX_KEYS) {
      return false;
    }

    const seenKeys = new Set<string>();
    for (const [rawKey, rawValue] of entries) {
      const key = rawKey.trim();
      if (!isValidSpecificationKey(key)) {
        return false;
      }
      if (seenKeys.has(key)) {
        return false;
      }
      seenKeys.add(key);

      if (typeof rawValue === 'string') {
        if (!isValidSpecificationStringValue(rawValue)) {
          return false;
        }
        continue;
      }

      if (typeof rawValue === 'number') {
        if (!Number.isFinite(rawValue)) {
          return false;
        }
        continue;
      }

      if (typeof rawValue === 'boolean' || rawValue === null) {
        continue;
      }

      return false;
    }

    return getAssetSpecificationsByteSize(value) <= SPECIFICATIONS_MAX_BYTES;
  },
  'Las especificaciones no son válidas.',
);

export const assetSpecificationsEditorRowSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1, 'La clave es obligatoria.')
    .max(
      SPECIFICATION_KEY_MAX,
      `La clave no puede superar los ${SPECIFICATION_KEY_MAX} caracteres.`,
    )
    .refine((value) => !CONTROL_CHARACTERS_REGEX.test(value), {
      message: 'La clave contiene caracteres de control no permitidos.',
    })
    .refine((value) => !isForbiddenSpecificationKey(value), {
      message: 'La clave no está permitida.',
    }),
  type: z.enum(['text', 'number', 'boolean']),
  value: z.string(),
});

export type AssetSpecificationEditorRow = z.infer<
  typeof assetSpecificationsEditorRowSchema
>;
