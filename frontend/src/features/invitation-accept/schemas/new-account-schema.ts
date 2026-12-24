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

export interface NewAccountSchemaContext {
  email: string;
}

export interface NewAccountFormValues {
  fullName: string;
  password: string;
  confirmPassword: string;
}

export function createNewAccountSchema(context: NewAccountSchemaContext) {
  return z
    .object({
      fullName: z
        .string()
        .trim()
        .min(
          FULL_NAME_MIN,
          'El nombre completo debe tener al menos 2 caracteres.',
        )
        .max(
          FULL_NAME_MAX,
          'El nombre completo no puede superar 120 caracteres.',
        )
        .regex(
          CONTROL_CHARS_RE,
          'El nombre completo contiene caracteres inválidos.',
        ),
      password: z.string(),
      confirmPassword: z.string().min(1, 'Confirmá la contraseña.'),
    })
    .superRefine((values, ctx) => {
      const { fullName, password, confirmPassword } = values;

      if (!hasMinPasswordLength(password)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['password'],
          message: 'La contraseña debe tener al menos 12 caracteres.',
        });
      }

      if (!isWithinPasswordMaxBytes(password)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['password'],
          message: 'La contraseña no puede superar 72 bytes.',
        });
      }

      if (!hasMinPasswordClasses(password)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['password'],
          message:
            'La contraseña debe incluir al menos 3 de estas 4 categorías: mayúsculas, minúsculas, números y símbolos.',
        });
      }

      if (passwordContainsEmail(password, context.email)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['password'],
          message: 'La contraseña no debe contener tu correo electrónico.',
        });
      }

      if (passwordContainsName(password, fullName)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['password'],
          message: 'La contraseña no debe contener tu nombre.',
        });
      }

      if (confirmPassword !== password) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['confirmPassword'],
          message: 'La confirmación de contraseña no coincide.',
        });
      }
    });
}
