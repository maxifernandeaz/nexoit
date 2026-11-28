export const MIN_ASSET_NAME_LENGTH = 2;
export const MAX_ASSET_NAME_LENGTH = 120;
export const MIN_ASSET_TAG_LENGTH = 1;
export const MAX_ASSET_TAG_LENGTH = 64;
export const MIN_BRAND_LENGTH = 1;
export const MAX_BRAND_LENGTH = 100;
export const MIN_MODEL_LENGTH = 1;
export const MAX_MODEL_LENGTH = 100;
export const MIN_SERIAL_NUMBER_LENGTH = 1;
export const MAX_SERIAL_NUMBER_LENGTH = 120;
export const MIN_LOCATION_LENGTH = 1;
export const MAX_LOCATION_LENGTH = 160;
export const MIN_NOTES_LENGTH = 1;
export const MAX_NOTES_LENGTH = 2000;
export const MIN_SEARCH_LENGTH = 1;
export const MAX_SEARCH_LENGTH = 100;

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MIN_LIMIT = 1;
export const MAX_LIMIT = 100;

export const MAX_SPECIFICATIONS_KEYS = 30;
export const MIN_SPECIFICATION_KEY_LENGTH = 1;
export const MAX_SPECIFICATION_KEY_LENGTH = 64;
export const MAX_SPECIFICATION_STRING_VALUE_LENGTH = 500;
export const MAX_SPECIFICATIONS_BYTES = 8192;
export const FORBIDDEN_SPECIFICATION_KEYS = new Set<string>([
  '__proto__',
  'constructor',
  'prototype',
]);

export const NO_CONTROL_CHARACTERS_REGEX = /^[^\p{Cc}]+$/u;
export const NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX =
  /^(?:[^\p{Cc}]|[\n\r\t])+$/u;

export const ASSET_TAG_UNIQUE_INDEX_NAME =
  'uq_assets_organization_id_asset_tag';
export const ASSET_STATUS_ASSIGNED_USER_CHECK_NAME =
  'assets_status_assigned_user_check';

export const ACCESS_DENIED_MESSAGE = 'Acceso denegado';
export const ORGANIZATION_NOT_FOUND_MESSAGE = 'Organización no encontrada';
export const ASSET_NOT_FOUND_MESSAGE = 'Activo no encontrado';
export const ORGANIZATION_SUSPENDED_MESSAGE =
  'La organización se encuentra suspendida';
export const ORGANIZATION_ID_REQUIRED_FOR_MSP_MESSAGE =
  'organizationId es obligatorio para sesiones MSP';
export const ASSIGNED_USER_INVALID_MESSAGE =
  'El usuario asignado no pertenece a la empresa cliente o no se encuentra activo';
export const RETIRED_ASSET_CANNOT_REACTIVATE_MESSAGE =
  'Un activo en estado RETIRED no puede reactivarse';
export const INACTIVE_STATUS_CANNOT_HAVE_ASSIGNED_USER_MESSAGE =
  'Un activo en estado IN_STOCK o RETIRED no puede tener un usuario asignado';
export const ASSET_TAG_ALREADY_IN_USE_MESSAGE =
  'El assetTag ya está en uso en esta organización';
export const AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE =
  'Debe indicar al menos un campo editable';
export const NON_NULLABLE_ASSET_FIELDS_MESSAGE =
  'Los campos name, category y status no pueden ser null';
export const UNASSIGNED_AND_ASSIGNED_USER_MUTUALLY_EXCLUSIVE_MESSAGE =
  'assignedUserId y unassigned son mutuamente excluyentes';

/**
 * Escapa los caracteres especiales de ILIKE en PostgreSQL:
 * Primero escapa '\', luego '%' y '_'.
 */
export function escapeLikePattern(input: string): string {
  return input
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_');
}
