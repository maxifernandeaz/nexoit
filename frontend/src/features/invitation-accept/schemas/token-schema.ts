import { z } from 'zod';

export const INVITATION_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function isValidInvitationToken(token: string): boolean {
  return INVITATION_TOKEN_RE.test(token);
}

export const manualTokenSchema = z.object({
  token: z
    .string()
    .trim()
    .min(1, 'Pegá el token de invitación.')
    .regex(
      INVITATION_TOKEN_RE,
      'El formato del token de invitación no es válido.',
    ),
});

export type ManualTokenFormValues = z.infer<typeof manualTokenSchema>;
