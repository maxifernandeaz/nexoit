import { Role } from '../../database/entities/enums.js';

export const MIN_FULL_NAME_LENGTH = 2;
export const MAX_FULL_NAME_LENGTH = 120;
export const MIN_SEARCH_LENGTH = 1;
export const MAX_SEARCH_LENGTH = 100;

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MIN_LIMIT = 1;
export const MAX_LIMIT = 100;

export const DEFAULT_INVITATION_TTL_HOURS = 168;
export const INVITATION_TOKEN_BYTES = 32;
export const INVITATION_TOKEN_LENGTH = 43;
export const INVITATION_TOKEN_REGEX = /^[A-Za-z0-9_-]{43}$/;
export const NO_CONTROL_CHARACTERS_REGEX = /^[^\p{Cc}]+$/u;

export const ORGANIZATION_ROLES = [
  Role.MSP_ADMIN,
  Role.MSP_TECHNICIAN,
  Role.CLIENT_ADMIN,
  Role.CLIENT_USER,
] as const;

export const INVITATION_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'REVOKED',
  'EXPIRED',
] as const;

export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

export const ACCESS_DENIED_MESSAGE = 'Acceso denegado';
export const ORGANIZATION_NOT_FOUND_MESSAGE = 'Organización no encontrada';
export const USER_NOT_FOUND_MESSAGE = 'Usuario no encontrado';
export const INVITATION_NOT_FOUND_MESSAGE = 'Invitación no encontrada';
export const INVALID_OR_EXPIRED_INVITATION_MESSAGE =
  'Invitación inválida o expirada';
export const INVALID_CREDENTIALS_MESSAGE = 'Credenciales inválidas';
export const CURRENT_PASSWORD_INCORRECT_MESSAGE =
  'Contraseña actual incorrecta';
export const NEW_PASSWORD_SAME_AS_CURRENT_MESSAGE =
  'La nueva contraseña debe ser distinta a la contraseña actual';
export const AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE =
  'Debe indicar al menos un campo editable';
export const NULL_FIELDS_NOT_ALLOWED_MESSAGE =
  'Los campos editables no pueden ser null';
export const ORGANIZATION_SUSPENDED_MESSAGE =
  'La organización se encuentra suspendida';
export const CANNOT_SELF_MODIFY_MEMBERSHIP_MESSAGE =
  'No podés modificar tu propia membership';
export const CANNOT_SELF_DELETE_MESSAGE = 'No podés eliminar tu propia cuenta';
export const LAST_MSP_ADMIN_MESSAGE =
  'No se puede desactivar o degradar al último MSP_ADMIN activo de la organización';
export const USER_HAS_EXTERNAL_MEMBERSHIPS_MESSAGE =
  'El usuario tiene memberships en otras organizaciones fuera de tu ámbito; desactivá su membership local en lugar de eliminar la cuenta';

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
