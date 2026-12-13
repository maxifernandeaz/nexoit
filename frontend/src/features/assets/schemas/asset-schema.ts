import { z } from 'zod';
import type {
  AssetCategory,
  AssetStatus,
  UpdateAssetRequest,
} from '@/api/generated';
import {
  assetSpecificationsSchema,
  type AssetSpecifications,
} from './asset-specifications';

export const ASSET_NAME_MIN = 2;
export const ASSET_NAME_MAX = 120;
export const ASSET_TAG_MAX = 64;
export const ASSET_BRAND_MAX = 100;
export const ASSET_MODEL_MAX = 100;
export const ASSET_SERIAL_MAX = 120;
export const ASSET_LOCATION_MAX = 160;
export const ASSET_NOTES_MAX = 2000;

export const ASSET_CATEGORIES = [
  'WORKSTATION',
  'LAPTOP',
  'SERVER',
  'NETWORK',
  'PRINTER',
  'PERIPHERAL',
  'MOBILE',
  'OTHER',
] as const satisfies readonly AssetCategory[];

export const ASSET_STATUSES = [
  'ACTIVE',
  'IN_STOCK',
  'IN_MAINTENANCE',
  'RETIRED',
] as const satisfies readonly AssetStatus[];

export const CREATE_ASSET_STATUSES = [
  'ACTIVE',
  'IN_STOCK',
  'IN_MAINTENANCE',
] as const satisfies readonly AssetStatus[];

export const NO_CONTROL_CHARACTERS_REGEX = /^[^\p{Cc}]+$/u;
export const NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_REGEX =
  /^[^\p{Cc}\n\r\t]+$/u;

const trimmedString = z.string().trim();

const optionalNoControlString = (max: number, tooLongMessage: string) =>
  trimmedString
    .max(max, tooLongMessage)
    .refine(
      (value) => value === '' || NO_CONTROL_CHARACTERS_REGEX.test(value),
      { message: 'El valor contiene caracteres de control no permitidos.' },
    )
    .transform((value) => (value === '' ? null : value));

const assetNameSchema = trimmedString
  .min(
    ASSET_NAME_MIN,
    `El nombre debe tener al menos ${ASSET_NAME_MIN} caracteres.`,
  )
  .max(
    ASSET_NAME_MAX,
    `El nombre no puede superar los ${ASSET_NAME_MAX} caracteres.`,
  )
  .regex(
    NO_CONTROL_CHARACTERS_REGEX,
    'El nombre contiene caracteres de control no permitidos.',
  );

const assetTagSchema = trimmedString
  .max(
    ASSET_TAG_MAX,
    `La etiqueta no puede superar los ${ASSET_TAG_MAX} caracteres.`,
  )
  .refine((value) => value === '' || NO_CONTROL_CHARACTERS_REGEX.test(value), {
    message: 'La etiqueta contiene caracteres de control no permitidos.',
  })
  .transform((value) => {
    if (value === '') {
      return null;
    }
    return value.toUpperCase();
  });

const assetNotesSchema = trimmedString
  .max(
    ASSET_NOTES_MAX,
    `Las notas no pueden superar los ${ASSET_NOTES_MAX} caracteres.`,
  )
  .refine(
    (value) =>
      value === '' || NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_REGEX.test(value),
    { message: 'Las notas contienen caracteres de control no permitidos.' },
  )
  .transform((value) => (value === '' ? null : value));

const optionalUuidSchema = trimmedString
  .refine(
    (value) =>
      value === '' || z.uuid({ version: 'v4' }).safeParse(value).success,
    {
      message: 'El responsable seleccionado no es válido.',
    },
  )
  .transform((value) => (value === '' ? null : value));

const specificationsSchema = z
  .union([assetSpecificationsSchema, z.null()])
  .optional()
  .transform((value) => value ?? null);

const assetBaseSchema = z.object({
  name: assetNameSchema,
  assetTag: assetTagSchema,
  category: z.enum(ASSET_CATEGORIES),
  status: z.enum(ASSET_STATUSES),
  assignedUserId: optionalUuidSchema,
  brand: optionalNoControlString(
    ASSET_BRAND_MAX,
    `La marca no puede superar los ${ASSET_BRAND_MAX} caracteres.`,
  ),
  model: optionalNoControlString(
    ASSET_MODEL_MAX,
    `El modelo no puede superar los ${ASSET_MODEL_MAX} caracteres.`,
  ),
  serialNumber: optionalNoControlString(
    ASSET_SERIAL_MAX,
    `El número de serie no puede superar los ${ASSET_SERIAL_MAX} caracteres.`,
  ),
  location: optionalNoControlString(
    ASSET_LOCATION_MAX,
    `La ubicación no puede superar los ${ASSET_LOCATION_MAX} caracteres.`,
  ),
  notes: assetNotesSchema,
  specifications: specificationsSchema,
});

function validateAssignmentAndStatus(
  value: { status: AssetStatus; assignedUserId: string | null },
  ctx: z.RefinementCtx,
) {
  if (value.status === 'IN_STOCK' && value.assignedUserId !== null) {
    ctx.addIssue({
      code: 'custom',
      path: ['assignedUserId'],
      message: 'Un activo en stock no puede tener responsable asignado.',
    });
  }

  if (value.status === 'RETIRED' && value.assignedUserId !== null) {
    ctx.addIssue({
      code: 'custom',
      path: ['assignedUserId'],
      message: 'Un activo retirado no puede tener responsable asignado.',
    });
  }
}

export const createAssetSchema = assetBaseSchema
  .extend({
    status: z.enum(CREATE_ASSET_STATUSES),
  })
  .superRefine(validateAssignmentAndStatus);

export const updateAssetSchema = assetBaseSchema.superRefine(
  validateAssignmentAndStatus,
);

export type CreateAssetFormValues = z.infer<typeof createAssetSchema>;
export type UpdateAssetFormValues = z.infer<typeof updateAssetSchema>;

export type NormalizedAssetValues = {
  name: string;
  assetTag: string | null;
  category: AssetCategory;
  status: AssetStatus;
  assignedUserId: string | null;
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  location: string | null;
  notes: string | null;
  specifications: AssetSpecifications | null;
};

export function buildAssetUpdatePayload(
  initial: NormalizedAssetValues,
  next: NormalizedAssetValues,
): UpdateAssetRequest {
  const payload: UpdateAssetRequest = {};

  if (next.name !== initial.name) payload.name = next.name;
  if (next.assetTag !== initial.assetTag) payload.assetTag = next.assetTag;
  if (next.category !== initial.category) payload.category = next.category;
  if (next.status !== initial.status) payload.status = next.status;
  if (next.assignedUserId !== initial.assignedUserId) {
    payload.assignedUserId = next.assignedUserId;
  }
  if (next.brand !== initial.brand) payload.brand = next.brand;
  if (next.model !== initial.model) payload.model = next.model;
  if (next.serialNumber !== initial.serialNumber) {
    payload.serialNumber = next.serialNumber;
  }
  if (next.location !== initial.location) payload.location = next.location;
  if (next.notes !== initial.notes) payload.notes = next.notes;

  const specsChanged =
    JSON.stringify(next.specifications) !==
    JSON.stringify(initial.specifications);
  if (specsChanged) {
    payload.specifications = next.specifications;
  }

  return payload;
}

export function hasAssetChanges(payload: UpdateAssetRequest): boolean {
  return Object.keys(payload).length > 0;
}
