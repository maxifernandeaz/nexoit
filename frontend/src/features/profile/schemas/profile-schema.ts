import { z } from 'zod';

const FULL_NAME_MIN = 2;
const FULL_NAME_MAX = 120;
const CONTROL_CHARS_RE = /^[^\p{Cc}]+$/u;
const NAME_TOKEN_SPLIT_RE = /[\s,.-]+/;

export interface ChangePasswordSchemaContext {
  email: string;
  fullName: string;
}

export interface UpdateProfileFormValues {
  fullName: string;
}

export interface ChangePasswordFormValues {
  currentPassword: string;
  newPassword: string;
  confirmNewPassword: string;
}

export const updateProfileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(FULL_NAME_MIN, 'El nombre completo debe tener al menos 2 caracteres.')
    .max(FULL_NAME_MAX, 'El nombre completo no puede superar 120 caracteres.')
    .regex(CONTROL_CHARS_RE, 'El nombre completo contiene caracteres inválidos.'),
});

function codePointLength(value: string): number {
  return Array.from(value).length;
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function countPasswordClasses(value: string): number {
  let count = 0;
  if (/\p{Lu}/u.test(value)) count += 1;
  if (/\p{Ll}/u.test(value)) count += 1;
  if (/\p{Nd}/u.test(value)) count += 1;
  if (/[^\p{L}\p{N}]/u.test(value)) count += 1;
  return count;
}

function normalizeForContains(value: string): string {
  return value.toLocaleLowerCase();
}

function containsInsensitive(haystack: string, needle: string): boolean {
  if (needle.length === 0) return false;
  return normalizeForContains(haystack).includes(normalizeForContains(needle));
}

function getNameTokens(fullName: string): string[] {
  return fullName
    .trim()
    .split(NAME_TOKEN_SPLIT_RE)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3);
}

export function createChangePasswordSchema(context: ChangePasswordSchemaContext) {
  const email = context.email.trim();
  const localPart = email.split('@')[0] ?? '';

  return z
    .object({
      currentPassword: z
        .string()
        .min(1, 'Ingresá tu contraseña actual.'),
      newPassword: z.string(),
      confirmNewPassword: z.string().min(1, 'Confirmá la nueva contraseña.'),
    })
    .superRefine((values, ctx) => {
      const { currentPassword, newPassword, confirmNewPassword } = values;

      if (codePointLength(newPassword) < 12) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['newPassword'],
          message: 'La nueva contraseña debe tener al menos 12 caracteres.',
        });
      }

      if (utf8ByteLength(newPassword) > 72) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['newPassword'],
          message: 'La nueva contraseña no puede superar 72 bytes.',
        });
      }

      if (countPasswordClasses(newPassword) < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['newPassword'],
          message:
            'La nueva contraseña debe incluir al menos 3 de estas 4 categorías: mayúsculas, minúsculas, números y símbolos.',
        });
      }

      if (newPassword === currentPassword) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['newPassword'],
          message: 'La nueva contraseña debe ser distinta a la contraseña actual.',
        });
      }

      if (email.length > 0 && containsInsensitive(newPassword, email)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['newPassword'],
          message: 'La nueva contraseña no debe contener tu correo electrónico.',
        });
      }

      if (localPart.length >= 3 && containsInsensitive(newPassword, localPart)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['newPassword'],
          message: 'La nueva contraseña no debe contener tu correo electrónico.',
        });
      }

      for (const token of getNameTokens(context.fullName)) {
        if (containsInsensitive(newPassword, token)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['newPassword'],
            message: 'La nueva contraseña no debe contener tu nombre.',
          });
          break;
        }
      }

      if (confirmNewPassword !== newPassword) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['confirmNewPassword'],
          message: 'La confirmación de contraseña no coincide.',
        });
      }
    });
}

export type UpdateProfileSchema = typeof updateProfileSchema;
export type ChangePasswordSchema = ReturnType<typeof createChangePasswordSchema>;
