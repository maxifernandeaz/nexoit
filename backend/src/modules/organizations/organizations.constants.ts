export const MIN_NAME_LENGTH = 2;
export const MAX_NAME_LENGTH = 120;
export const MIN_SLUG_LENGTH = 3;
export const MAX_SLUG_LENGTH = 60;
export const MIN_SEARCH_LENGTH = 1;
export const MAX_SEARCH_LENGTH = 100;

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;
export const MIN_LIMIT = 1;

export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const NO_CONTROL_CHARACTERS_REGEX = /^[^\p{Cc}]+$/u;

export const ACCESS_DENIED_MESSAGE = 'Acceso denegado';
export const INVALID_SESSION_MESSAGE = 'Sesión inválida o expirada';
export const ORGANIZATION_NOT_FOUND_MESSAGE = 'Organización no encontrada';
export const SLUG_ALREADY_IN_USE_MESSAGE = 'El slug ya está en uso';
export const CANNOT_DELETE_HAS_CLIENTS_MESSAGE =
  'No se puede eliminar la organización porque tiene empresas cliente asociadas';
export const CANNOT_DELETE_HAS_ACTIVE_MEMBERSHIPS_MESSAGE =
  'No se puede eliminar la organización porque tiene memberships activas';
export const CANNOT_DELETE_HAS_ASSETS_MESSAGE =
  'No se puede eliminar la organización porque tiene activos de inventario no eliminados';
export const CANNOT_DELETE_HAS_TICKETS_MESSAGE =
  'No se puede eliminar la organización porque tiene tickets asociados no eliminados';
export const CANNOT_DELETE_HAS_MAINTENANCE_TASKS_MESSAGE =
  'No se puede eliminar la organización porque tiene tareas de mantenimiento asociadas no eliminadas';
export const AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE =
  'Debe indicar al menos un campo editable';
export const NULL_FIELDS_NOT_ALLOWED_MESSAGE =
  'Los campos editables no pueden ser null';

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
