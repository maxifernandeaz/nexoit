import type {
  MaintenanceOrganizationSummary,
  MaintenanceStatus,
  MembershipRole,
  OrganizationStatus,
  OrganizationType,
  PlatformRole,
  Role,
  TicketOrganizationSummary,
  TicketStatus,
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
export type AssetAction = 'read' | 'create' | 'edit' | 'delete';
export type TicketAction =
  | 'read'
  | 'create'
  | 'edit'
  | 'delete'
  | 'comment'
  | 'internalNote'
  | 'clientTransition';
export type MaintenanceAction = 'read' | 'create' | 'edit' | 'delete';
export type RouteAccessAction = 'read';
export type PermissionAction =
  | OrganizationAction
  | UserAction
  | InvitationAction
  | AssetAction
  | TicketAction
  | MaintenanceAction
  | RouteAccessAction;

export interface TargetOrganizationContext {
  id: string;
  type: OrganizationType;
  /**
   * Estado de la organización objetivo.
   *
   * `null` representa un estado no verificado por la sesión (por ejemplo, la
   * `activeOrganization` de una sesión `CLIENT`, que no incluye `status`). No
   * debe confundirse con `SUSPENDED`: cada recurso resuelve la autorización de
   * mutación según su matriz y el estado disponible, y el backend es la
   * autoridad final sobre el estado real al ejecutar la operación.
   */
  status: OrganizationStatus | null;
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

function canAccessAssets(ctx: PermissionContext, action: AssetAction): boolean {
  if (ctx.scope === 'NONE') {
    return false;
  }

  if (ctx.scope === 'PLATFORM' && ctx.platformRole === 'PLATFORM_ADMIN') {
    return false;
  }

  const target = ctx.targetOrganization;

  if (!target) {
    if (action !== 'read') {
      return false;
    }
    return (
      (ctx.scope === 'MSP' &&
        (ctx.role === 'MSP_ADMIN' || ctx.role === 'MSP_TECHNICIAN')) ||
      (ctx.scope === 'CLIENT' &&
        (ctx.role === 'CLIENT_ADMIN' ||
          ctx.role === 'CLIENT_USER' ||
          ctx.role === 'MSP_ADMIN' ||
          ctx.role === 'MSP_TECHNICIAN'))
    );
  }

  if (target.type !== 'CLIENT') {
    return false;
  }

  if (target.status === 'SUSPENDED') {
    if (action !== 'read') {
      return false;
    }
    return (
      (ctx.scope === 'MSP' &&
        (ctx.role === 'MSP_ADMIN' || ctx.role === 'MSP_TECHNICIAN')) ||
      (ctx.scope === 'CLIENT' &&
        (ctx.role === 'CLIENT_ADMIN' || ctx.role === 'CLIENT_USER'))
    );
  }

  if (action === 'read') {
    return (
      (ctx.scope === 'MSP' &&
        (ctx.role === 'MSP_ADMIN' || ctx.role === 'MSP_TECHNICIAN')) ||
      (ctx.scope === 'CLIENT' &&
        (ctx.role === 'CLIENT_ADMIN' || ctx.role === 'CLIENT_USER'))
    );
  }

  if (action === 'create' || action === 'edit') {
    return (
      (ctx.scope === 'MSP' &&
        (ctx.role === 'MSP_ADMIN' || ctx.role === 'MSP_TECHNICIAN')) ||
      (ctx.scope === 'CLIENT' && ctx.role === 'CLIENT_ADMIN')
    );
  }

  // delete
  return (
    (ctx.scope === 'MSP' && ctx.role === 'MSP_ADMIN') ||
    (ctx.scope === 'CLIENT' && ctx.role === 'CLIENT_ADMIN')
  );
}

export function canAssignAsset(ctx: PermissionContext): boolean {
  return can(ctx, 'assets', 'edit') && can(ctx, 'users', 'read');
}

function canAccessTickets(
  ctx: PermissionContext,
  action: TicketAction,
): boolean {
  if (ctx.scope === 'NONE' || ctx.scope === 'PLATFORM') {
    return false;
  }

  const isMspActor =
    (ctx.scope === 'MSP' || ctx.scope === 'CLIENT') &&
    (ctx.role === 'MSP_ADMIN' || ctx.role === 'MSP_TECHNICIAN');
  const isClientActor =
    ctx.scope === 'CLIENT' &&
    (ctx.role === 'CLIENT_ADMIN' || ctx.role === 'CLIENT_USER');
  const isAuthorizedActor = isMspActor || isClientActor;

  if (!isAuthorizedActor) {
    return false;
  }

  const target = ctx.targetOrganization;

  if (!target) {
    return action === 'read' || action === 'create';
  }

  if (target.type !== 'CLIENT') {
    return false;
  }

  if (target.status === 'SUSPENDED') {
    return action === 'read';
  }

  switch (action) {
    case 'read':
    case 'create':
    case 'comment':
      return true;
    case 'edit':
    case 'internalNote':
      return isMspActor;
    case 'delete':
      return (
        (ctx.scope === 'MSP' || ctx.scope === 'CLIENT') &&
        ctx.role === 'MSP_ADMIN'
      );
    case 'clientTransition':
      return isClientActor;
  }
}

export interface TicketPermissionSubject {
  organizationId: string;
  organization: Pick<TicketOrganizationSummary, 'id' | 'status'>;
  status: TicketStatus;
  requesterId?: string | null;
}

function canAccessTicketInstance(
  ctx: PermissionContext,
  ticket: TicketPermissionSubject,
  currentUserId: string | null,
  action: TicketAction,
): boolean {
  if (ctx.scope === 'NONE' || ctx.scope === 'PLATFORM') {
    return false;
  }

  if (ctx.scope === 'CLIENT' && ctx.organizationId !== ticket.organizationId) {
    return false;
  }

  if (ctx.scope === 'CLIENT' && ctx.role === 'CLIENT_USER') {
    if (!currentUserId || ticket.requesterId !== currentUserId) {
      return false;
    }
  }

  const ticketCtx: PermissionContext = {
    ...ctx,
    targetOrganization: {
      id: ticket.organization.id,
      type: 'CLIENT',
      status: ticket.organization.status,
    },
  };

  return can(ticketCtx, 'tickets', action);
}

export function canViewTicket(
  ctx: PermissionContext,
  ticket: TicketPermissionSubject,
  currentUserId: string | null,
): boolean {
  return canAccessTicketInstance(ctx, ticket, currentUserId, 'read');
}

export function canEditTicket(
  ctx: PermissionContext,
  ticket: TicketPermissionSubject,
  currentUserId: string | null,
): boolean {
  return (
    ticket.status !== 'CLOSED' &&
    canAccessTicketInstance(ctx, ticket, currentUserId, 'edit')
  );
}

export function canDeleteTicket(
  ctx: PermissionContext,
  ticket: TicketPermissionSubject,
  currentUserId: string | null,
): boolean {
  return canAccessTicketInstance(ctx, ticket, currentUserId, 'delete');
}

export function canCommentOnTicket(
  ctx: PermissionContext,
  ticket: TicketPermissionSubject,
  currentUserId: string | null,
): boolean {
  return (
    ticket.status !== 'CLOSED' &&
    canAccessTicketInstance(ctx, ticket, currentUserId, 'comment')
  );
}

export function canAddInternalNoteOnTicket(
  ctx: PermissionContext,
  ticket: TicketPermissionSubject,
  currentUserId: string | null,
): boolean {
  return (
    ticket.status !== 'CLOSED' &&
    canAccessTicketInstance(ctx, ticket, currentUserId, 'internalNote')
  );
}

export function canTransitionTicketAsClient(
  ctx: PermissionContext,
  ticket: TicketPermissionSubject,
  currentUserId: string | null,
): boolean {
  return (
    ticket.status === 'RESOLVED' &&
    canAccessTicketInstance(ctx, ticket, currentUserId, 'clientTransition')
  );
}

function canAccessMaintenance(
  ctx: PermissionContext,
  action: MaintenanceAction,
): boolean {
  if (ctx.scope === 'NONE' || ctx.scope === 'PLATFORM') {
    return false;
  }

  const isMspActor =
    (ctx.scope === 'MSP' || ctx.scope === 'CLIENT') &&
    (ctx.role === 'MSP_ADMIN' || ctx.role === 'MSP_TECHNICIAN');
  const isClientActor =
    ctx.scope === 'CLIENT' &&
    (ctx.role === 'CLIENT_ADMIN' || ctx.role === 'CLIENT_USER');

  if (!isMspActor && !isClientActor) {
    return false;
  }

  const target = ctx.targetOrganization;

  if (!target) {
    if (action === 'read') {
      return true;
    }
    if (action === 'create') {
      return isMspActor;
    }
    return false;
  }

  if (target.type !== 'CLIENT') {
    return false;
  }

  if (target.status === 'SUSPENDED') {
    return action === 'read';
  }

  switch (action) {
    case 'read':
      return true;
    case 'create':
    case 'edit':
      return isMspActor;
    case 'delete':
      return (
        (ctx.scope === 'MSP' || ctx.scope === 'CLIENT') &&
        ctx.role === 'MSP_ADMIN'
      );
  }
}

export interface MaintenancePermissionSubject {
  organizationId: string;
  organization: Pick<MaintenanceOrganizationSummary, 'id' | 'status'>;
  status: MaintenanceStatus;
}

function canAccessMaintenanceTaskInstance(
  ctx: PermissionContext,
  task: MaintenancePermissionSubject,
  action: MaintenanceAction,
): boolean {
  if (ctx.scope === 'NONE' || ctx.scope === 'PLATFORM') {
    return false;
  }

  if (ctx.scope === 'CLIENT' && ctx.organizationId !== task.organizationId) {
    return false;
  }

  const taskCtx: PermissionContext = {
    ...ctx,
    targetOrganization: {
      id: task.organization.id,
      type: 'CLIENT',
      status: task.organization.status,
    },
  };

  return can(taskCtx, 'maintenance', action);
}

export function canViewMaintenanceTask(
  ctx: PermissionContext,
  task: MaintenancePermissionSubject,
): boolean {
  return canAccessMaintenanceTaskInstance(ctx, task, 'read');
}

export function canEditMaintenanceTask(
  ctx: PermissionContext,
  task: MaintenancePermissionSubject,
): boolean {
  return (
    task.status !== 'COMPLETED' &&
    task.status !== 'CANCELLED' &&
    canAccessMaintenanceTaskInstance(ctx, task, 'edit')
  );
}

export function canDeleteMaintenanceTask(
  ctx: PermissionContext,
  task: MaintenancePermissionSubject,
): boolean {
  return canAccessMaintenanceTaskInstance(ctx, task, 'delete');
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

  if (resource === 'assets') {
    if (
      action === 'read' ||
      action === 'create' ||
      action === 'edit' ||
      action === 'delete'
    ) {
      return canAccessAssets(ctx, action);
    }
    return false;
  }

  if (resource === 'tickets') {
    if (
      action === 'read' ||
      action === 'create' ||
      action === 'edit' ||
      action === 'delete' ||
      action === 'comment' ||
      action === 'internalNote' ||
      action === 'clientTransition'
    ) {
      return canAccessTickets(ctx, action);
    }
    return false;
  }

  if (resource === 'maintenance') {
    if (
      action === 'read' ||
      action === 'create' ||
      action === 'edit' ||
      action === 'delete'
    ) {
      return canAccessMaintenance(ctx, action);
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
