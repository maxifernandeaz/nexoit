import { z } from 'zod';

export interface ExistingAccountFormValues {
  password: string;
}

export const existingAccountSchema = z.object({
  password: z.string().min(1, 'Ingresá tu contraseña actual.'),
});
