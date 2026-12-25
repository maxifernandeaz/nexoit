import { describe, expect, it } from 'vitest';
import {
  buildAssetsLink,
  buildMaintenanceLink,
  buildOrganizationsLink,
  buildTicketsLink,
} from './dashboard-links';

const ORG_ID = '11111111-1111-4111-8111-111111111111';

describe('dashboard-links', () => {
  it('buildOrganizationsLink construye ruta base y filtro status válido', () => {
    expect(buildOrganizationsLink()).toBe('/organizations');
    expect(buildOrganizationsLink('ACTIVE')).toBe(
      '/organizations?status=ACTIVE',
    );
    expect(buildOrganizationsLink('SUSPENDED')).toBe(
      '/organizations?status=SUSPENDED',
    );
  });

  it('buildAssetsLink propaga organizationId, status y assignment sin valores vacíos', () => {
    expect(buildAssetsLink()).toBe('/assets');
    expect(buildAssetsLink({ organizationId: null })).toBe('/assets');
    expect(
      buildAssetsLink({
        organizationId: ORG_ID,
        status: 'IN_MAINTENANCE',
        assignment: 'UNASSIGNED',
      }),
    ).toBe(
      `/assets?organizationId=${ORG_ID}&status=IN_MAINTENANCE&assignment=UNASSIGNED`,
    );
  });

  it('buildTicketsLink propaga organizationId, status y assignment compatibles con /tickets', () => {
    expect(buildTicketsLink()).toBe('/tickets');
    expect(
      buildTicketsLink({
        organizationId: ORG_ID,
        status: 'WAITING_CLIENT',
      }),
    ).toBe(`/tickets?organizationId=${ORG_ID}&status=WAITING_CLIENT`);
    expect(buildTicketsLink({ assignment: 'UNASSIGNED' })).toBe(
      '/tickets?assignment=UNASSIGNED',
    );
  });

  it('buildMaintenanceLink propaga organizationId, overdue y assignment compatibles con /maintenance', () => {
    expect(buildMaintenanceLink()).toBe('/maintenance');
    expect(
      buildMaintenanceLink({
        organizationId: ORG_ID,
        overdue: 'OVERDUE',
      }),
    ).toBe(`/maintenance?organizationId=${ORG_ID}&overdue=OVERDUE`);
    expect(buildMaintenanceLink({ assignment: 'UNASSIGNED' })).toBe(
      '/maintenance?assignment=UNASSIGNED',
    );
  });
});
