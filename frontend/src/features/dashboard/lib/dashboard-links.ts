import type {
  AssetStatus,
  OrganizationStatus,
  TicketStatus,
} from '@/api/generated';
import { ROUTE_PATHS } from '@/app/router/route-paths';

function buildPathWithQuery(
  basePath: string,
  entries: Record<string, string | null | undefined>,
): string {
  const params = new URLSearchParams();

  for (const [key, rawValue] of Object.entries(entries)) {
    const value = rawValue?.trim();
    if (value) {
      params.set(key, value);
    }
  }

  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

export function buildOrganizationsLink(status?: OrganizationStatus): string {
  return buildPathWithQuery(ROUTE_PATHS.ORGANIZATIONS, { status });
}

export function buildAssetsLink(params?: {
  organizationId?: string | null;
  status?: AssetStatus;
  assignment?: 'UNASSIGNED';
}): string {
  return buildPathWithQuery(ROUTE_PATHS.ASSETS, {
    organizationId: params?.organizationId,
    status: params?.status,
    assignment: params?.assignment,
  });
}

export function buildTicketsLink(params?: {
  organizationId?: string | null;
  status?: TicketStatus;
  assignment?: 'UNASSIGNED';
}): string {
  return buildPathWithQuery(ROUTE_PATHS.TICKETS, {
    organizationId: params?.organizationId,
    status: params?.status,
    assignment: params?.assignment,
  });
}

export function buildMaintenanceLink(params?: {
  organizationId?: string | null;
  overdue?: 'OVERDUE';
  assignment?: 'UNASSIGNED';
}): string {
  return buildPathWithQuery(ROUTE_PATHS.MAINTENANCE, {
    organizationId: params?.organizationId,
    overdue: params?.overdue,
    assignment: params?.assignment,
  });
}
