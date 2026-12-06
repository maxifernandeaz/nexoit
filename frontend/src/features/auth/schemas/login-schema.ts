import { z } from 'zod';

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Ingresá tu correo electrónico')
    .email('Ingresá un correo electrónico válido')
    .transform((value) => value.toLowerCase()),
  password: z
    .string()
    .min(1, 'Ingresá tu contraseña')
    .max(512, 'La contraseña no puede superar los 512 caracteres'),
});

export type LoginFormValues = z.infer<typeof loginSchema>;
