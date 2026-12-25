import { matchPath } from 'react-router';
import type {
  PermissionContext,
  PermissionResource,
} from '@/permissions/permissions';
import { ROUTE_PATHS } from './route-paths';

const EXCLUDED_REDIRECT_PATHS = new Set<string>([
  ROUTE_PATHS.ROOT,
  ROUTE_PATHS.LOGIN,
  ROUTE_PATHS.SELECT_ORGANIZATION,
  ROUTE_PATHS.FORBIDDEN,
]);

const PATH_RESOURCE_MAP: ReadonlyArray<{
  prefix: string;
  resource: PermissionResource;
}> = [
  { prefix: ROUTE_PATHS.DASHBOARD, resource: 'dashboard' },
  { prefix: ROUTE_PATHS.ORGANIZATIONS, resource: 'organizations' },
  { prefix: ROUTE_PATHS.USERS, resource: 'users' },
  { prefix: ROUTE_PATHS.INVITATIONS, resource: 'invitations' },
  { prefix: ROUTE_PATHS.ASSETS, resource: 'assets' },
  { prefix: ROUTE_PATHS.TICKETS, resource: 'tickets' },
  { prefix: ROUTE_PATHS.MAINTENANCE, resource: 'maintenance' },
  { prefix: ROUTE_PATHS.AUDIT_LOGS, resource: 'audit' },
  { prefix: ROUTE_PATHS.PROFILE, resource: 'profile' },
];

export function getDefaultRouteForSession(ctx: PermissionContext): string {
  if (ctx.scope === 'PLATFORM') {
    return ROUTE_PATHS.ORGANIZATIONS;
  }

  if (ctx.scope === 'MSP' || ctx.scope === 'CLIENT') {
    return ROUTE_PATHS.DASHBOARD;
  }

  return ROUTE_PATHS.LOGIN;
}

export function sanitizeRedirectPath(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== 'string') {
    return null;
  }

  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return null;
  }

  if (trimmed.includes('\\')) {
    return null;
  }

  // Rechaza caracteres de control ASCII (0x00-0x1f, 0x7f)
  for (let index = 0; index < trimmed.length; index += 1) {
    const code = trimmed.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return null;
    }
  }

  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (parsed.origin !== 'http://localhost') {
      return null;
    }

    if (EXCLUDED_REDIRECT_PATHS.has(parsed.pathname)) {
      return null;
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export function getResourceForPath(
  pathname: string,
): PermissionResource | null {
  const normalized = pathname.trim();
  if (matchPath(ROUTE_PATHS.INVITATIONS_ACCEPT, normalized) !== null) {
    return null;
  }

  for (const entry of PATH_RESOURCE_MAP) {
    if (
      normalized === entry.prefix ||
      normalized.startsWith(`${entry.prefix}/`)
    ) {
      return entry.resource;
    }
  }

  return null;
}
