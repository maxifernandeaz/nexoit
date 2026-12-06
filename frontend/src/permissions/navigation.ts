import {
  can,
  type PermissionContext,
  type PermissionResource,
  type TenantScope,
} from './permissions';

export type NavIconName =
  | 'dashboard'
  | 'organizations'
  | 'users'
  | 'invitations'
  | 'assets'
  | 'tickets'
  | 'maintenance'
  | 'audit';

export interface NavItem {
  id: string;
  label: string;
  to: string;
  icon: NavIconName;
  resource: PermissionResource;
  badgeScope?: TenantScope;
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    to: '/dashboard',
    icon: 'dashboard',
    resource: 'dashboard',
  },
  {
    id: 'organizations',
    label: 'Organizaciones',
    to: '/organizations',
    icon: 'organizations',
    resource: 'organizations',
  },
  {
    id: 'users',
    label: 'Usuarios',
    to: '/users',
    icon: 'users',
    resource: 'users',
  },
  {
    id: 'invitations',
    label: 'Invitaciones',
    to: '/invitations',
    icon: 'invitations',
    resource: 'invitations',
  },
  {
    id: 'assets',
    label: 'Inventario',
    to: '/assets',
    icon: 'assets',
    resource: 'assets',
  },
  {
    id: 'tickets',
    label: 'Tickets',
    to: '/tickets',
    icon: 'tickets',
    resource: 'tickets',
  },
  {
    id: 'maintenance',
    label: 'Mantenimiento',
    to: '/maintenance',
    icon: 'maintenance',
    resource: 'maintenance',
  },
  {
    id: 'audit',
    label: 'Auditoría',
    to: '/audit-logs',
    icon: 'audit',
    resource: 'audit',
  },
];

export function getVisibleNavigation(ctx: PermissionContext): NavItem[] {
  const sessionCtx: PermissionContext = {
    ...ctx,
    targetOrganization: null,
  };

  return NAV_ITEMS.filter((item) => can(sessionCtx, item.resource, 'read'));
}
