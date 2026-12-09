import { z } from 'zod';
import { ORGANIZATION_ROLES } from '../../users/schemas/membership-schema';

export const createInvitationSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Ingresá el correo electrónico')
    .email('Ingresá un correo electrónico válido')
    .max(254, 'El correo no puede superar los 254 caracteres')
    .transform((value) => value.toLowerCase()),
  role: z.enum(ORGANIZATION_ROLES),
});

export type CreateInvitationFormValues = z.infer<typeof createInvitationSchema>;
