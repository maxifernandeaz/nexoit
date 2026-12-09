import { z } from 'zod';
import type { MembershipRole } from '@/api/generated';

export const ORGANIZATION_ROLES = [
  'MSP_ADMIN',
  'MSP_TECHNICIAN',
  'CLIENT_ADMIN',
  'CLIENT_USER',
] as const satisfies readonly MembershipRole[];

export const updateMembershipSchema = z.object({
  role: z.enum(ORGANIZATION_ROLES),
  isActive: z.boolean(),
});

export type UpdateMembershipFormValues = z.infer<typeof updateMembershipSchema>;
