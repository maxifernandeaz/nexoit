import { z } from 'zod';
import {
  CONTROL_CHARS_RE,
  FULL_NAME_MAX,
  FULL_NAME_MIN,
  hasMinPasswordClasses,
  hasMinPasswordLength,
  isWithinPasswordMaxBytes,
  passwordContainsEmail,
  passwordContainsName,
} from '@/lib/password-policy';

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
    .regex(
      CONTROL_CHARS_RE,
      'El nombre completo contiene caracteres inválidos.',
    ),
});

export function createChangePasswordSchema(
  context: ChangePasswordSchemaContext,
) {
  return z
    .object({
      currentPassword: z.string().min(1, 'Ingresá tu contraseña actual.'),
      newPassword: z.string(),
      confirmNewPassword: z.string().min(1, 'Confirmá la nueva contraseña.'),
    })
    .superRefine((values, ctx) => {
      const { currentPassword, newPassword, confirmNewPassword } = values;

      if (!hasMinPasswordLength(newPassword)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['newPassword'],
          message: 'La nueva contraseña debe tener al menos 12 caracteres.',
        });
      }

      if (!isWithinPasswordMaxBytes(newPassword)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['newPassword'],
          message: 'La nueva contraseña no puede superar 72 bytes.',
        });
      }

      if (!hasMinPasswordClasses(newPassword)) {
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
          message:
            'La nueva contraseña debe ser distinta a la contraseña actual.',
        });
      }

      if (passwordContainsEmail(newPassword, context.email)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['newPassword'],
          message:
            'La nueva contraseña no debe contener tu correo electrónico.',
        });
      }

      if (passwordContainsName(newPassword, context.fullName)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['newPassword'],
          message: 'La nueva contraseña no debe contener tu nombre.',
        });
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
export type ChangePasswordSchema = ReturnType<
  typeof createChangePasswordSchema
>;
