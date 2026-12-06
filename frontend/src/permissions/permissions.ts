import type {
  MembershipRole,
  OrganizationStatus,
  OrganizationType,
  PlatformRole,
  Role,
} from '@/api/generated';
import type { AuthState } from '@/stores/auth.store';

export type TenantScope = 'PLATFORM' | 'MSP' | 'CLIENT' | 'NONE';

export type PermissionResource =
  | 'dashboard'
  | 'organizations'
  | 'users'
  | 'invitations'
  | 'assets'
  | 'tickets'
  | 'maintenance'
  | 'audit'
  | 'profile';

export type OrganizationAction =
  'read' | 'create' | 'edit' | 'suspend' | 'reactivate' | 'delete' | 'mutate';
export type UserAction = 'read' | 'updateMembership' | 'delete';
export type InvitationAction = 'read' | 'create' | 'revoke';
export type RouteAccessAction = 'read';
export type PermissionAction =
  OrganizationAction | UserAction | InvitationAction | RouteAccessAction;

export interface TargetOrganizationContext {
  id: string;
  type: OrganizationType;
  status: OrganizationStatus;
}

export interface PermissionContext {
  scope: TenantScope;
  role: Role | null;
  platformRole: PlatformRole | null;
  organizationId: string | null;
  organizationType: OrganizationType | null;
  targetOrganization: TargetOrganizationContext | null;
}

export function buildPermissionContext(
  auth: Pick<AuthState, 'status' | 'user' | 'activeOrganization'>,
  targetOrganization: TargetOrganizationContext | null = null,
): PermissionContext {
  if (auth.status !== 'authenticated' || !auth.user) {
    return {
      scope: 'NONE',
      role: null,
      platformRole: null,
      organizationId: null,
      organizationType: null,
      targetOrganization: null,
    };
  }

  if (auth.user.platformRole === 'PLATFORM_ADMIN') {
    return {
      scope: 'PLATFORM',
      role: null,
      platformRole: 'PLATFORM_ADMIN',
      organizationId: null,
      organizationType: null,
      targetOrganization,
    };
  }

  if (auth.activeOrganization) {
    return {
      scope: auth.activeOrganization.type === 'MSP' ? 'MSP' : 'CLIENT',
      role: auth.activeOrganization.role,
      platformRole: null,
      organizationId: auth.activeOrganization.id,
      organizationType: auth.activeOrganization.type,
      targetOrganization,
    };
  }

  return {
    scope: 'NONE',
    role: null,
    platformRole: null,
    organizationId: null,
    organizationType: null,
    targetOrganization: null,
  };
}

function canAccessOrganizations(
  ctx: PermissionContext,
  action: PermissionAction,
): boolean {
  const isPlatformAdmin =
    ctx.scope === 'PLATFORM' && ctx.platformRole === 'PLATFORM_ADMIN';
  const isMspAdmin = ctx.scope === 'MSP' && ctx.role === 'MSP_ADMIN';

  if (!isPlatformAdmin && !isMspAdmin) {
    return false;
  }

  if (action === 'read' || action === 'create') {
    return true;
  }

  if (!ctx.targetOrganization) {
    return action === 'mutate';
  }

  const { id, type, status } = ctx.targetOrganization;

  if (isPlatformAdmin && type !== 'MSP') {
    return false;
  }

  if (isMspAdmin && type === 'MSP') {
    if (ctx.organizationId !== id) {
      return false;
    }
    if (action === 'edit') {
      return true;
    }
    if (action === 'mutate') {
      return status !== 'SUSPENDED';
    }
    return false;
  }

  switch (action) {
    case 'edit':
    case 'delete':
      return true;
    case 'suspend':
    case 'mutate':
      return status !== 'SUSPENDED';
    case 'reactivate':
      return status === 'SUSPENDED';
    default:
      return false;
  }
}

function canAccessUsers(ctx: PermissionContext, action: UserAction): boolean {
  const isMspAdmin = ctx.scope === 'MSP' && ctx.role === 'MSP_ADMIN';
  const isClientAdmin = ctx.scope === 'CLIENT' && ctx.role === 'CLIENT_ADMIN';

  if (!isMspAdmin && !isClientAdmin) {
    return false;
  }

  if (!ctx.targetOrganization) {
    return action === 'read';
  }

  if (action === 'read') {
    return true;
  }

  return ctx.targetOrganization.status !== 'SUSPENDED';
}

function canAccessInvitations(
  ctx: PermissionContext,
  action: InvitationAction,
): boolean {
  const isPlatformAdmin =
    ctx.scope === 'PLATFORM' && ctx.platformRole === 'PLATFORM_ADMIN';
  const isMspAdmin = ctx.scope === 'MSP' && ctx.role === 'MSP_ADMIN';
  const isClientAdmin = ctx.scope === 'CLIENT' && ctx.role === 'CLIENT_ADMIN';

  if (!isPlatformAdmin && !isMspAdmin && !isClientAdmin) {
    return false;
  }

  if (!ctx.targetOrganization) {
    return action === 'read';
  }

  if (isPlatformAdmin && ctx.targetOrganization.type !== 'MSP') {
    return false;
  }

  if (action === 'read') {
    return true;
  }

  return ctx.targetOrganization.status !== 'SUSPENDED';
}

export function can(
  ctx: PermissionContext,
  resource: PermissionResource,
  action: PermissionAction,
): boolean {
  if (ctx.scope === 'NONE') {
    return false;
  }

  if (resource === 'organizations') {
    return canAccessOrganizations(ctx, action);
  }

  if (resource === 'users') {
    if (
      action === 'read' ||
      action === 'updateMembership' ||
      action === 'delete'
    ) {
      return canAccessUsers(ctx, action);
    }
    return false;
  }

  if (resource === 'invitations') {
    if (action === 'read' || action === 'create' || action === 'revoke') {
      return canAccessInvitations(ctx, action);
    }
    return false;
  }

  if (action !== 'read') {
    return false;
  }

  switch (resource) {
    case 'profile':
      return true;

    case 'dashboard':
    case 'assets':
    case 'tickets':
    case 'maintenance':
      return ctx.scope === 'MSP' || ctx.scope === 'CLIENT';

    case 'audit':
      return (
        ((ctx.scope === 'MSP' || ctx.scope === 'CLIENT') &&
          ctx.role === 'MSP_ADMIN') ||
        (ctx.scope === 'CLIENT' && ctx.role === 'CLIENT_ADMIN')
      );
  }

  return false;
}

export function canManageUser(
  targetCtx: PermissionContext,
  targetMembershipRole: MembershipRole,
  action: 'updateMembership' | 'delete',
): boolean {
  if (!can(targetCtx, 'users', action)) {
    return false;
  }
  if (targetCtx.scope === 'CLIENT' && targetCtx.role === 'CLIENT_ADMIN') {
    return targetMembershipRole === 'CLIENT_USER';
  }
  return true;
}

export function canRevokeInvitation(
  targetCtx: PermissionContext,
  invitationRole: MembershipRole,
): boolean {
  if (!can(targetCtx, 'invitations', 'revoke')) {
    return false;
  }
  if (
    targetCtx.scope === 'PLATFORM' &&
    targetCtx.platformRole === 'PLATFORM_ADMIN'
  ) {
    return invitationRole === 'MSP_ADMIN';
  }
  if (targetCtx.scope === 'CLIENT' && targetCtx.role === 'CLIENT_ADMIN') {
    return invitationRole === 'CLIENT_USER';
  }
  return true;
}
