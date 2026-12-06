import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router';
import {
  getDefaultRouteForSession,
  getResourceForPath,
  sanitizeRedirectPath,
} from '@/app/router/route-access';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import { ForbiddenPage } from '@/components/shared/forbidden-page';
import {
  buildPermissionContext,
  can,
  type PermissionContext,
  type PermissionResource,
} from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';

interface GuardProps {
  children?: ReactNode;
}

interface RequirePermissionProps extends GuardProps {
  resource: PermissionResource;
}

function resolveAuthenticatedRedirect(
  ctx: PermissionContext,
  safeRedirect: string | null,
): string {
  if (safeRedirect) {
    const resource = getResourceForPath(safeRedirect);
    if (resource === null || can(ctx, resource, 'read')) {
      return safeRedirect;
    }
  }

  return getDefaultRouteForSession(ctx);
}

function appendRedirectParam(
  basePath: string,
  safeRedirect: string | null,
): string {
  if (!safeRedirect) {
    return basePath;
  }

  return `${basePath}?redirect=${encodeURIComponent(safeRedirect)}`;
}

export function PublicOnlyRoute({ children }: GuardProps) {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);
  const [searchParams] = useSearchParams();

  if (status === 'unknown') {
    return null;
  }

  const safeRedirect = sanitizeRedirectPath(searchParams.get('redirect'));

  if (status === 'authenticated') {
    const ctx = buildPermissionContext({ status, user, activeOrganization });
    return (
      <Navigate to={resolveAuthenticatedRedirect(ctx, safeRedirect)} replace />
    );
  }

  if (status === 'pending_organization') {
    return (
      <Navigate
        to={appendRedirectParam(ROUTE_PATHS.SELECT_ORGANIZATION, safeRedirect)}
        replace
      />
    );
  }

  return <>{children ?? <Outlet />}</>;
}

export function PendingOrganizationRoute({ children }: GuardProps) {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);
  const [searchParams] = useSearchParams();

  if (status === 'unknown') {
    return null;
  }

  if (status === 'unauthenticated') {
    return <Navigate to={ROUTE_PATHS.LOGIN} replace />;
  }

  if (status === 'authenticated') {
    const safeRedirect = sanitizeRedirectPath(searchParams.get('redirect'));
    const ctx = buildPermissionContext({ status, user, activeOrganization });
    return (
      <Navigate to={resolveAuthenticatedRedirect(ctx, safeRedirect)} replace />
    );
  }

  return <>{children ?? <Outlet />}</>;
}

export function ProtectedRoute({ children }: GuardProps) {
  const status = useAuthStore((state) => state.status);
  const location = useLocation();

  if (status === 'unknown') {
    return null;
  }

  const safeRedirect = sanitizeRedirectPath(
    `${location.pathname}${location.search}${location.hash}`,
  );

  if (status === 'unauthenticated') {
    return (
      <Navigate
        to={appendRedirectParam(ROUTE_PATHS.LOGIN, safeRedirect)}
        replace
      />
    );
  }

  if (status === 'pending_organization') {
    return (
      <Navigate
        to={appendRedirectParam(ROUTE_PATHS.SELECT_ORGANIZATION, safeRedirect)}
        replace
      />
    );
  }

  return <>{children ?? <Outlet />}</>;
}

export function DefaultSessionRedirect() {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const ctx = buildPermissionContext({ status, user, activeOrganization });
  return <Navigate to={getDefaultRouteForSession(ctx)} replace />;
}

export function RequirePermission({
  resource,
  children,
}: RequirePermissionProps) {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const ctx = buildPermissionContext({ status, user, activeOrganization });

  if (!can(ctx, resource, 'read')) {
    return <ForbiddenPage />;
  }

  return <>{children ?? <Outlet />}</>;
}
