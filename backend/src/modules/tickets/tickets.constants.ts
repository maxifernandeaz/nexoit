export const MIN_TICKET_TITLE_LENGTH = 3;
export const MAX_TICKET_TITLE_LENGTH = 160;
export const MIN_TICKET_DESCRIPTION_LENGTH = 1;
export const MAX_TICKET_DESCRIPTION_LENGTH = 5000;
export const MIN_TICKET_COMMENT_BODY_LENGTH = 1;
export const MAX_TICKET_COMMENT_BODY_LENGTH = 5000;
export const MIN_SEARCH_LENGTH = 1;
export const MAX_SEARCH_LENGTH = 100;

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MIN_LIMIT = 1;
export const MAX_LIMIT = 100;

export const NO_CONTROL_CHARACTERS_REGEX = /^[^\p{Cc}]+$/u;
export const NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX =
  /^(?:[^\p{Cc}]|[\n\r\t])+$/u;

export const TICKET_NUMBER_UNIQUE_INDEX_NAME =
  'uq_tickets_msp_id_ticket_number';
export const TICKET_CODE_UNIQUE_INDEX_NAME = 'uq_tickets_msp_id_code';
export const TICKET_NUMBER_CHECK_NAME = 'tickets_ticket_number_check';
export const TICKET_CLOSED_AT_STATUS_CHECK_NAME =
  'tickets_closed_at_status_check';
export const TICKET_MSP_ORG_DISTINCT_CHECK_NAME =
  'tickets_msp_org_distinct_check';

export const ACCESS_DENIED_MESSAGE = 'Acceso denegado';
export const ORGANIZATION_NOT_FOUND_MESSAGE = 'Organización no encontrada';
export const TICKET_NOT_FOUND_MESSAGE = 'Ticket no encontrado';
export const ORGANIZATION_SUSPENDED_MESSAGE =
  'La organización se encuentra suspendida';
export const ORGANIZATION_ID_REQUIRED_FOR_MSP_MESSAGE =
  'organizationId es obligatorio para sesiones MSP';
export const REQUESTER_INVALID_MESSAGE =
  'El usuario solicitante no pertenece a la empresa cliente o no se encuentra activo';
export const ASSIGNED_TECHNICIAN_INVALID_MESSAGE =
  'El técnico asignado no pertenece al MSP o no se encuentra activo';
export const ASSET_INVALID_MESSAGE =
  'El activo indicado no pertenece a la empresa cliente o no se encuentra disponible';
export const CLOSED_TICKET_IMMUTABLE_MESSAGE =
  'Un ticket en estado CLOSED no puede modificarse';
export const CLIENT_ONLY_RESOLVED_TRANSITION_MESSAGE =
  'El cliente solo puede confirmar el cierre o reabrir un ticket en estado RESOLVED';
export const CLOSED_TICKET_NO_COMMENTS_MESSAGE =
  'No se pueden agregar comentarios a un ticket cerrado';
export const INTERNAL_COMMENT_FORBIDDEN_FOR_CLIENT_MESSAGE =
  'Solo el personal del MSP puede crear notas internas';
export const AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE =
  'Debe indicar al menos un campo editable';
export const NON_NULLABLE_TICKET_FIELDS_MESSAGE =
  'Los campos title, description, priority, category y status no pueden ser null';
export const UNASSIGNED_AND_ASSIGNED_TO_MUTUALLY_EXCLUSIVE_MESSAGE =
  'assignedToId y unassigned son mutuamente excluyentes';
export const TICKET_CODE_CONFLICT_MESSAGE =
  'Conflicto de numeración al generar el ticket, intente nuevamente';
export const TICKET_INVALID_STATE_CONSTRAINT_MESSAGE =
  'Los datos del ticket violan una restricción de integridad';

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
