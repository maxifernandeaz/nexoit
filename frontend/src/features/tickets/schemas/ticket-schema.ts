import { z } from 'zod';
import type {
  TicketCategory,
  TicketPriority,
  TicketResponse,
  TicketStatus,
  UpdateTicketRequest,
} from '@/api/generated';

export const TICKET_TITLE_MIN = 3;
export const TICKET_TITLE_MAX = 160;
export const TICKET_DESCRIPTION_MIN = 1;
export const TICKET_DESCRIPTION_MAX = 5000;
export const TICKET_COMMENT_BODY_MIN = 1;
export const TICKET_COMMENT_BODY_MAX = 5000;

export const NO_CONTROL_CHARACTERS_REGEX = /^[^\p{Cc}]+$/u;
export const NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX =
  /^(?:[^\p{Cc}]|[\n\r\t])+$/u;

export const TICKET_STATUSES = [
  'OPEN',
  'IN_PROGRESS',
  'WAITING_CLIENT',
  'RESOLVED',
  'CLOSED',
] as const satisfies readonly TicketStatus[];

export const TICKET_PRIORITIES = [
  'LOW',
  'MEDIUM',
  'HIGH',
  'URGENT',
] as const satisfies readonly TicketPriority[];

export const TICKET_CATEGORIES = [
  'HARDWARE',
  'SOFTWARE',
  'NETWORK',
  'ACCESS',
  'OTHER',
] as const satisfies readonly TicketCategory[];

const trimmedString = z.string().trim();

const ticketTitleSchema = trimmedString
  .min(
    TICKET_TITLE_MIN,
    `El título debe tener al menos ${TICKET_TITLE_MIN} caracteres.`,
  )
  .max(
    TICKET_TITLE_MAX,
    `El título no puede superar los ${TICKET_TITLE_MAX} caracteres.`,
  )
  .regex(
    NO_CONTROL_CHARACTERS_REGEX,
    'El título contiene caracteres de control no permitidos.',
  );

const ticketDescriptionSchema = trimmedString
  .min(TICKET_DESCRIPTION_MIN, 'La descripción es obligatoria.')
  .max(
    TICKET_DESCRIPTION_MAX,
    `La descripción no puede superar los ${TICKET_DESCRIPTION_MAX} caracteres.`,
  )
  .regex(
    NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX,
    'La descripción contiene caracteres de control no permitidos.',
  );

const nullableUuidSchema = z
  .string()
  .trim()
  .transform((value) => (value === '' ? null : value))
  .refine(
    (value) =>
      value === null || z.uuid({ version: 'v4' }).safeParse(value).success,
    { message: 'Debe seleccionar un identificador válido.' },
  );

export const createTicketFormSchema = z.object({
  organizationId: z
    .string()
    .trim()
    .refine(
      (value) =>
        value === '' || z.uuid({ version: 'v4' }).safeParse(value).success,
      { message: 'La organización cliente es inválida.' },
    ),
  title: ticketTitleSchema,
  description: ticketDescriptionSchema,
  category: z.enum(TICKET_CATEGORIES, {
    message: 'Seleccioná una categoría válida.',
  }),
  priority: z.enum(TICKET_PRIORITIES, {
    message: 'Seleccioná una prioridad válida.',
  }),
  requesterId: nullableUuidSchema,
  assignedToId: nullableUuidSchema,
  assetId: nullableUuidSchema,
});

export type CreateTicketFormValues = z.input<typeof createTicketFormSchema>;
export type CreateTicketFormOutput = z.output<typeof createTicketFormSchema>;

export const editTicketFormSchema = z.object({
  title: ticketTitleSchema,
  description: ticketDescriptionSchema,
  category: z.enum(TICKET_CATEGORIES, {
    message: 'Seleccioná una categoría válida.',
  }),
  priority: z.enum(TICKET_PRIORITIES, {
    message: 'Seleccioná una prioridad válida.',
  }),
  status: z.enum(TICKET_STATUSES, {
    message: 'Seleccioná un estado válido.',
  }),
  assignedToId: nullableUuidSchema,
  assetId: nullableUuidSchema,
});

export type EditTicketFormValues = z.input<typeof editTicketFormSchema>;
export type EditTicketFormOutput = z.output<typeof editTicketFormSchema>;

export const createTicketCommentSchema = z.object({
  body: trimmedString
    .min(TICKET_COMMENT_BODY_MIN, 'El comentario no puede estar vacío.')
    .max(
      TICKET_COMMENT_BODY_MAX,
      `El comentario no puede superar los ${TICKET_COMMENT_BODY_MAX} caracteres.`,
    )
    .regex(
      NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX,
      'El comentario contiene caracteres de control no permitidos.',
    ),
  isInternal: z.boolean(),
});

export type CreateTicketCommentFormValues = z.input<
  typeof createTicketCommentSchema
>;
export type CreateTicketCommentFormOutput = z.output<
  typeof createTicketCommentSchema
>;

export function buildUpdateTicketPayload(
  original: Pick<
    TicketResponse,
    | 'title'
    | 'description'
    | 'priority'
    | 'category'
    | 'status'
    | 'assignedToId'
    | 'assetId'
  >,
  next: EditTicketFormOutput,
): UpdateTicketRequest {
  const payload: UpdateTicketRequest = {};

  if (next.title !== original.title) {
    payload.title = next.title;
  }
  if (next.description !== original.description) {
    payload.description = next.description;
  }
  if (next.priority !== original.priority) {
    payload.priority = next.priority;
  }
  if (next.category !== original.category) {
    payload.category = next.category;
  }
  if (next.status !== original.status) {
    payload.status = next.status;
  }
  if (next.assignedToId !== original.assignedToId) {
    payload.assignedToId = next.assignedToId;
  }
  if (next.assetId !== original.assetId) {
    payload.assetId = next.assetId;
  }

  return payload;
}
