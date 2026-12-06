import type {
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

export type OrganizationAction = 'read' | 'mutate' | 'reactivate' | 'delete';
export type RouteAccessAction = 'read';
export type PermissionAction = OrganizationAction | RouteAccessAction;

export interface TargetOrganizationContext {
  id: string;
  type: OrganizationType;
  status: OrganizationStatus;
}

export interface PermissionContext {
  scope: TenantScope;
  role: Role | null;
  platformRole: PlatformRole | null;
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
      organizationType: null,
      targetOrganization: null,
    };
  }

  if (auth.user.platformRole === 'PLATFORM_ADMIN') {
    return {
      scope: 'PLATFORM',
      role: null,
      platformRole: 'PLATFORM_ADMIN',
      organizationType: null,
      targetOrganization,
    };
  }

  if (auth.activeOrganization) {
    return {
      scope: auth.activeOrganization.type === 'MSP' ? 'MSP' : 'CLIENT',
      role: auth.activeOrganization.role,
      platformRole: null,
      organizationType: auth.activeOrganization.type,
      targetOrganization,
    };
  }

  return {
    scope: 'NONE',
    role: null,
    platformRole: null,
    organizationType: null,
    targetOrganization: null,
  };
}

function canAccessOrganizations(
  ctx: PermissionContext,
  action: PermissionAction,
): boolean {
  if (ctx.scope === 'PLATFORM' && ctx.platformRole === 'PLATFORM_ADMIN') {
    if (action === 'read') {
      return true;
    }

    if (!ctx.targetOrganization) {
      return action === 'mutate';
    }

    if (ctx.targetOrganization.type !== 'MSP') {
      return false;
    }

    if (action === 'mutate') {
      return ctx.targetOrganization.status !== 'SUSPENDED';
    }

    if (action === 'reactivate') {
      return ctx.targetOrganization.status === 'SUSPENDED';
    }

    if (action === 'delete') {
      return true;
    }

    return false;
  }

  if (ctx.scope === 'MSP' && ctx.role === 'MSP_ADMIN') {
    if (action === 'read') {
      return true;
    }

    if (!ctx.targetOrganization) {
      return action === 'mutate';
    }

    if (action === 'mutate') {
      return ctx.targetOrganization.status !== 'SUSPENDED';
    }

    if (action === 'reactivate') {
      return (
        ctx.targetOrganization.type === 'CLIENT' &&
        ctx.targetOrganization.status === 'SUSPENDED'
      );
    }

    if (action === 'delete') {
      return ctx.targetOrganization.type === 'CLIENT';
    }

    return false;
  }

  return false;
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

    case 'users':
      return (
        (ctx.scope === 'MSP' && ctx.role === 'MSP_ADMIN') ||
        (ctx.scope === 'CLIENT' && ctx.role === 'CLIENT_ADMIN')
      );

    case 'invitations':
      return (
        (ctx.scope === 'PLATFORM' && ctx.platformRole === 'PLATFORM_ADMIN') ||
        (ctx.scope === 'MSP' && ctx.role === 'MSP_ADMIN') ||
        (ctx.scope === 'CLIENT' && ctx.role === 'CLIENT_ADMIN')
      );

    case 'audit':
      return (
        ((ctx.scope === 'MSP' || ctx.scope === 'CLIENT') &&
          ctx.role === 'MSP_ADMIN') ||
        (ctx.scope === 'CLIENT' && ctx.role === 'CLIENT_ADMIN')
      );
  }
}
