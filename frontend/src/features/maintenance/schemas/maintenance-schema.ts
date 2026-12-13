import { z } from 'zod';
import type {
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceTaskResponse,
  UpdateMaintenanceTaskRequest,
} from '@/api/generated';
import { dateTimeLocalToIsoUtc } from '../lib/maintenance-formatters';

export const MAINTENANCE_TITLE_MIN = 3;
export const MAINTENANCE_TITLE_MAX = 160;
export const MAINTENANCE_TEXT_MIN = 1;
export const MAINTENANCE_TEXT_MAX = 4000;

export const NO_CONTROL_CHARACTERS_REGEX = /^[^\p{Cc}]+$/u;
export const NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX =
  /^(?:[^\p{Cc}]|[\n\r\t])+$/u;

export const MAINTENANCE_STATUSES = [
  'SCHEDULED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
] as const satisfies readonly MaintenanceStatus[];

export const MAINTENANCE_PRIORITIES = [
  'LOW',
  'MEDIUM',
  'HIGH',
  'URGENT',
] as const satisfies readonly MaintenancePriority[];

export const MAINTENANCE_FREQUENCIES = [
  'NONE',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'YEARLY',
] as const satisfies readonly MaintenanceFrequency[];

const trimmedString = z.string().trim();

const maintenanceTitleSchema = trimmedString
  .min(
    MAINTENANCE_TITLE_MIN,
    `El título debe tener al menos ${MAINTENANCE_TITLE_MIN} caracteres.`,
  )
  .max(
    MAINTENANCE_TITLE_MAX,
    `El título no puede superar los ${MAINTENANCE_TITLE_MAX} caracteres.`,
  )
  .regex(
    NO_CONTROL_CHARACTERS_REGEX,
    'El título contiene caracteres de control no permitidos.',
  );

function buildNullableTextSchema(fieldLabel: string) {
  return trimmedString
    .transform((value) => (value === '' ? null : value))
    .refine(
      (value) => value === null || value.length >= MAINTENANCE_TEXT_MIN,
      {
        message: `${fieldLabel} debe tener al menos ${MAINTENANCE_TEXT_MIN} carácter.`,
      },
    )
    .refine(
      (value) => value === null || value.length <= MAINTENANCE_TEXT_MAX,
      {
        message: `${fieldLabel} no puede superar los ${MAINTENANCE_TEXT_MAX} caracteres.`,
      },
    )
    .refine(
      (value) =>
        value === null ||
        NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX.test(value),
      {
        message: `${fieldLabel} contiene caracteres de control no permitidos.`,
      },
    );
}

const nullableUuidSchema = z
  .string()
  .trim()
  .transform((value) => (value === '' ? null : value))
  .refine(
    (value) =>
      value === null || z.uuid({ version: 'v4' }).safeParse(value).success,
    { message: 'Debe seleccionar un identificador válido.' },
  );

const scheduledAtLocalSchema = trimmedString
  .min(1, 'La fecha y hora programada es obligatoria.')
  .refine((value) => dateTimeLocalToIsoUtc(value) !== null, {
    message: 'Ingresá una fecha y hora válida.',
  });

export const createMaintenanceTaskFormSchema = z.object({
  organizationId: z
    .string()
    .trim()
    .refine(
      (value) =>
        value === '' || z.uuid({ version: 'v4' }).safeParse(value).success,
      { message: 'La organización cliente es inválida.' },
    ),
  title: maintenanceTitleSchema,
  description: buildNullableTextSchema('La descripción'),
  priority: z.enum(MAINTENANCE_PRIORITIES, {
    message: 'Seleccioná una prioridad válida.',
  }),
  frequency: z.enum(MAINTENANCE_FREQUENCIES, {
    message: 'Seleccioná una frecuencia válida.',
  }),
  scheduledAtLocal: scheduledAtLocalSchema,
  assignedToId: nullableUuidSchema,
  assetId: nullableUuidSchema,
});

export type CreateMaintenanceTaskFormValues = z.input<
  typeof createMaintenanceTaskFormSchema
>;
export type CreateMaintenanceTaskFormOutput = z.output<
  typeof createMaintenanceTaskFormSchema
>;

export const editMaintenanceTaskFormSchema = z.object({
  title: maintenanceTitleSchema,
  description: buildNullableTextSchema('La descripción'),
  priority: z.enum(MAINTENANCE_PRIORITIES, {
    message: 'Seleccioná una prioridad válida.',
  }),
  frequency: z.enum(MAINTENANCE_FREQUENCIES, {
    message: 'Seleccioná una frecuencia válida.',
  }),
  scheduledAtLocal: scheduledAtLocalSchema,
  assignedToId: nullableUuidSchema,
  assetId: nullableUuidSchema,
});

export type EditMaintenanceTaskFormValues = z.input<
  typeof editMaintenanceTaskFormSchema
>;
export type EditMaintenanceTaskFormOutput = z.output<
  typeof editMaintenanceTaskFormSchema
>;

export const completeMaintenanceTaskSchema = z.object({
  completionNotes: buildNullableTextSchema('Las notas de cierre'),
});

export type CompleteMaintenanceTaskFormValues = z.input<
  typeof completeMaintenanceTaskSchema
>;
export type CompleteMaintenanceTaskFormOutput = z.output<
  typeof completeMaintenanceTaskSchema
>;

export const cancelMaintenanceTaskSchema = z.object({
  cancellationReason: buildNullableTextSchema('El motivo de cancelación'),
});

export type CancelMaintenanceTaskFormValues = z.input<
  typeof cancelMaintenanceTaskSchema
>;
export type CancelMaintenanceTaskFormOutput = z.output<
  typeof cancelMaintenanceTaskSchema
>;

export function buildUpdateMaintenanceTaskPayload(
  original: Pick<
    MaintenanceTaskResponse,
    | 'title'
    | 'description'
    | 'priority'
    | 'frequency'
    | 'status'
    | 'scheduledAt'
    | 'assignedToId'
    | 'assetId'
  >,
  next: EditMaintenanceTaskFormOutput,
): UpdateMaintenanceTaskRequest {
  const payload: UpdateMaintenanceTaskRequest = {};

  if (next.title !== original.title) {
    payload.title = next.title;
  }

  if (next.description !== original.description) {
    payload.description = next.description;
  }

  if (next.priority !== original.priority) {
    payload.priority = next.priority;
  }

  if (next.frequency !== original.frequency) {
    payload.frequency = next.frequency;
  }

  if (next.assignedToId !== original.assignedToId) {
    payload.assignedToId = next.assignedToId;
  }

  if (next.assetId !== original.assetId) {
    payload.assetId = next.assetId;
  }

  if (original.status === 'SCHEDULED') {
    const nextIso = dateTimeLocalToIsoUtc(next.scheduledAtLocal);
    const originalTime = new Date(original.scheduledAt).getTime();
    const nextTime = nextIso ? new Date(nextIso).getTime() : Number.NaN;

    if (nextIso && Number.isFinite(nextTime) && nextTime !== originalTime) {
      payload.scheduledAt = nextIso;
    }
  }

  return payload;
}
