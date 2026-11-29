export const MIN_MAINTENANCE_TITLE_LENGTH = 3;
export const MAX_MAINTENANCE_TITLE_LENGTH = 160;
export const MIN_MAINTENANCE_TEXT_LENGTH = 1;
export const MAX_MAINTENANCE_TEXT_LENGTH = 4000;
export const MIN_SEARCH_LENGTH = 1;
export const MAX_SEARCH_LENGTH = 100;

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MIN_LIMIT = 1;
export const MAX_LIMIT = 100;

export const NO_CONTROL_CHARACTERS_REGEX = /^[^\p{Cc}]+$/u;
export const NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX =
  /^(?:[^\p{Cc}]|[\n\r\t])+$/u;
export const ISO_8601_WITH_TIMEZONE_REGEX =
  /T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)$/;

export const MAINTENANCE_NUMBER_UNIQUE_INDEX_NAME =
  'uq_maintenance_tasks_msp_id_task_number';
export const MAINTENANCE_CODE_UNIQUE_INDEX_NAME =
  'uq_maintenance_tasks_msp_id_code';
export const MAINTENANCE_PREVIOUS_TASK_UNIQUE_INDEX_NAME =
  'uq_maintenance_tasks_previous_task_id';

export const MAINTENANCE_TASK_NUMBER_CHECK_NAME =
  'maintenance_tasks_task_number_check';
export const MAINTENANCE_MSP_ORG_DISTINCT_CHECK_NAME =
  'maintenance_tasks_msp_org_distinct_check';
export const MAINTENANCE_COMPLETED_AT_STATUS_CHECK_NAME =
  'maintenance_tasks_completed_at_status_check';
export const MAINTENANCE_CANCELLED_AT_STATUS_CHECK_NAME =
  'maintenance_tasks_cancelled_at_status_check';
export const MAINTENANCE_COMPLETION_NOTES_STATUS_CHECK_NAME =
  'maintenance_tasks_completion_notes_status_check';
export const MAINTENANCE_CANCELLATION_REASON_STATUS_CHECK_NAME =
  'maintenance_tasks_cancellation_reason_status_check';
export const MAINTENANCE_PREVIOUS_TASK_DISTINCT_CHECK_NAME =
  'maintenance_tasks_previous_task_distinct_check';

export const ACCESS_DENIED_MESSAGE = 'Acceso denegado';
export const ORGANIZATION_NOT_FOUND_MESSAGE = 'Organización no encontrada';
export const MAINTENANCE_TASK_NOT_FOUND_MESSAGE =
  'Tarea de mantenimiento no encontrada';
export const ORGANIZATION_SUSPENDED_MESSAGE =
  'La organización se encuentra suspendida';
export const ORGANIZATION_ID_REQUIRED_FOR_MSP_MESSAGE =
  'organizationId es obligatorio para sesiones MSP';
export const ASSIGNED_TECHNICIAN_INVALID_MESSAGE =
  'El técnico asignado no pertenece al MSP o no se encuentra activo';
export const ASSET_INVALID_MESSAGE =
  'El activo indicado no pertenece a la empresa cliente o no se encuentra disponible';
export const TERMINAL_MAINTENANCE_TASK_IMMUTABLE_MESSAGE =
  'Una tarea de mantenimiento en estado terminal no puede modificarse';
export const SCHEDULED_AT_EDIT_ONLY_WHEN_SCHEDULED_MESSAGE =
  'Solo se puede modificar scheduledAt cuando el estado resultante es SCHEDULED';
export const COMPLETION_NOTES_ONLY_WHEN_COMPLETED_MESSAGE =
  'completionNotes solo puede establecerse cuando el estado resultante es COMPLETED';
export const CANCELLATION_REASON_ONLY_WHEN_CANCELLED_MESSAGE =
  'cancellationReason solo puede establecerse cuando el estado resultante es CANCELLED';
export const AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE =
  'Debe indicar al menos un campo editable';
export const NON_NULLABLE_CREATE_MAINTENANCE_FIELDS_MESSAGE =
  'Los campos title y scheduledAt no pueden ser null';
export const NON_NULLABLE_UPDATE_MAINTENANCE_FIELDS_MESSAGE =
  'Los campos title, status, priority, frequency y scheduledAt no pueden ser null';
export const UNASSIGNED_AND_ASSIGNED_TO_MUTUALLY_EXCLUSIVE_MESSAGE =
  'assignedToId y unassigned son mutuamente excluyentes';
export const INVALID_BOOLEAN_FILTER_MESSAGE =
  'El valor booleano debe ser true o false';
export const MAINTENANCE_CODE_CONFLICT_MESSAGE =
  'Conflicto de numeración al generar la tarea de mantenimiento, intente nuevamente';
export const MAINTENANCE_RECURRENCE_CONFLICT_MESSAGE =
  'La tarea ya cuenta con una instancia recurrente sucesora';
export const MAINTENANCE_INVALID_STATE_CONSTRAINT_MESSAGE =
  'Los datos de la tarea de mantenimiento violan una restricción de integridad';

/**
 * Escapa los caracteres especiales de ILIKE en PostgreSQL:
 * primero '\', luego '%' y '_'.
 */
export function escapeLikePattern(input: string): string {
  return input
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_');
}
