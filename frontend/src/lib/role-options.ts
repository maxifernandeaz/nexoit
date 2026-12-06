import type {
  MembershipRole,
  OrganizationType,
  PlatformRole,
  Role,
} from '@/api/generated';

export interface RoleOptionsActor {
  platformRole: PlatformRole | null;
  role: Role | null;
}

export function getOrganizationRoleOptions(
  actor: RoleOptionsActor,
  organizationType: OrganizationType,
): readonly MembershipRole[] {
  if (actor.platformRole === 'PLATFORM_ADMIN') {
    return organizationType === 'MSP' ? ['MSP_ADMIN'] : [];
  }
  if (actor.role === 'MSP_ADMIN') {
    return organizationType === 'MSP'
      ? ['MSP_ADMIN', 'MSP_TECHNICIAN']
      : ['CLIENT_ADMIN', 'CLIENT_USER'];
  }
  if (actor.role === 'CLIENT_ADMIN') {
    return organizationType === 'CLIENT' ? ['CLIENT_USER'] : [];
  }
  return [];
}
