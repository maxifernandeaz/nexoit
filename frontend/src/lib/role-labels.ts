import type { MembershipRole } from '@/api/generated';

export const ROLE_LABELS: Record<MembershipRole, string> = {
  MSP_ADMIN: 'Administrador MSP',
  MSP_TECHNICIAN: 'Técnico MSP',
  CLIENT_ADMIN: 'Administrador Cliente',
  CLIENT_USER: 'Usuario Cliente',
};

export function formatRoleLabel(role: MembershipRole): string {
  return ROLE_LABELS[role] ?? role;
}
