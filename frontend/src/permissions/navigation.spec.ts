import { describe, expect, it } from 'vitest';
import type { OrganizationOption, UserSummary } from '@/api/generated';
import { getVisibleNavigation } from './navigation';
import { buildPermissionContext } from './permissions';

const platformUser: UserSummary = {
  id: 'u-plat',
  email: 'platform@nexoit.local',
  fullName: 'Platform Admin',
  platformRole: 'PLATFORM_ADMIN',
};

const tenantUser: UserSummary = {
  id: 'u-tenant',
  email: 'user@nexoit.local',
  fullName: 'Tenant User',
  platformRole: null,
};

function makeOrg(
  type: OrganizationOption['type'],
  role: OrganizationOption['role'],
): OrganizationOption {
  return {
    id: `org-${type.toLowerCase()}`,
    name: `Org ${type}`,
    slug: `org-${type.toLowerCase()}`,
    type,
    mspId: type === 'CLIENT' ? 'org-msp' : null,
    role,
  };
}

describe('getVisibleNavigation', () => {
  it('retorna lista vacía cuando no hay sesión autenticada', () => {
    const ctx = buildPermissionContext({
      status: 'unauthenticated',
      user: null,
      activeOrganization: null,
    });
    expect(getVisibleNavigation(ctx)).toEqual([]);
  });

  it('retorna ítems exactos por rol y ámbito de sesión', () => {
    const ids = (items: ReturnType<typeof getVisibleNavigation>) =>
      items.map((item) => item.id);

    expect(
      ids(
        getVisibleNavigation(
          buildPermissionContext({
            status: 'authenticated',
            user: platformUser,
            activeOrganization: null,
          }),
        ),
      ),
    ).toEqual(['organizations', 'invitations']);

    expect(
      ids(
        getVisibleNavigation(
          buildPermissionContext({
            status: 'authenticated',
            user: tenantUser,
            activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
          }),
        ),
      ),
    ).toEqual([
      'dashboard',
      'organizations',
      'users',
      'invitations',
      'assets',
      'tickets',
      'maintenance',
      'audit',
    ]);

    expect(
      ids(
        getVisibleNavigation(
          buildPermissionContext({
            status: 'authenticated',
            user: tenantUser,
            activeOrganization: makeOrg('CLIENT', 'MSP_ADMIN'),
          }),
        ),
      ),
    ).toEqual(['dashboard', 'assets', 'tickets', 'maintenance', 'audit']);

    expect(
      ids(
        getVisibleNavigation(
          buildPermissionContext({
            status: 'authenticated',
            user: tenantUser,
            activeOrganization: makeOrg('MSP', 'MSP_TECHNICIAN'),
          }),
        ),
      ),
    ).toEqual(['dashboard', 'assets', 'tickets', 'maintenance']);

    expect(
      ids(
        getVisibleNavigation(
          buildPermissionContext({
            status: 'authenticated',
            user: tenantUser,
            activeOrganization: makeOrg('CLIENT', 'CLIENT_ADMIN'),
          }),
        ),
      ),
    ).toEqual([
      'dashboard',
      'users',
      'invitations',
      'assets',
      'tickets',
      'maintenance',
      'audit',
    ]);

    expect(
      ids(
        getVisibleNavigation(
          buildPermissionContext({
            status: 'authenticated',
            user: tenantUser,
            activeOrganization: makeOrg('CLIENT', 'CLIENT_USER'),
          }),
        ),
      ),
    ).toEqual(['dashboard', 'assets', 'tickets', 'maintenance']);
  });
});
