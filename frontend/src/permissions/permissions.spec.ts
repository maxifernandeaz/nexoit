import { describe, expect, it } from 'vitest';
import type { OrganizationOption, UserSummary } from '@/api/generated';
import {
  buildPermissionContext,
  can,
  type PermissionResource,
} from './permissions';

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

const ALL_RESOURCES: PermissionResource[] = [
  'dashboard',
  'organizations',
  'users',
  'invitations',
  'assets',
  'tickets',
  'maintenance',
  'audit',
  'profile',
];

describe('permissions RBAC', () => {
  it('deniega todo acceso cuando la sesión no está autenticada', () => {
    const ctx = buildPermissionContext({
      status: 'unauthenticated',
      user: null,
      activeOrganization: null,
    });

    expect(ctx.scope).toBe('NONE');
    for (const resource of ALL_RESOURCES) {
      expect(can(ctx, resource, 'read')).toBe(false);
    }
  });

  it('evalúa correctamente PLATFORM_ADMIN en ámbito PLATFORM', () => {
    const ctx = buildPermissionContext({
      status: 'authenticated',
      user: platformUser,
      activeOrganization: null,
    });

    expect(ctx.scope).toBe('PLATFORM');
    expect(can(ctx, 'organizations', 'read')).toBe(true);
    expect(can(ctx, 'organizations', 'mutate')).toBe(true);
    expect(can(ctx, 'invitations', 'read')).toBe(true);
    expect(can(ctx, 'profile', 'read')).toBe(true);

    expect(can(ctx, 'dashboard', 'read')).toBe(false);
    expect(can(ctx, 'users', 'read')).toBe(false);
    expect(can(ctx, 'assets', 'read')).toBe(false);
    expect(can(ctx, 'tickets', 'read')).toBe(false);
    expect(can(ctx, 'maintenance', 'read')).toBe(false);
    expect(can(ctx, 'audit', 'read')).toBe(false);
  });

  it('diferencia MSP_ADMIN en sesión MSP vs sesión CLIENT (ocultando organizations, users e invitations en CLIENT)', () => {
    const mspCtx = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
    });

    expect(can(mspCtx, 'dashboard', 'read')).toBe(true);
    expect(can(mspCtx, 'organizations', 'read')).toBe(true);
    expect(can(mspCtx, 'users', 'read')).toBe(true);
    expect(can(mspCtx, 'invitations', 'read')).toBe(true);
    expect(can(mspCtx, 'assets', 'read')).toBe(true);
    expect(can(mspCtx, 'tickets', 'read')).toBe(true);
    expect(can(mspCtx, 'maintenance', 'read')).toBe(true);
    expect(can(mspCtx, 'audit', 'read')).toBe(true);
    expect(can(mspCtx, 'profile', 'read')).toBe(true);

    const clientCtx = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('CLIENT', 'MSP_ADMIN'),
    });

    expect(can(clientCtx, 'dashboard', 'read')).toBe(true);
    expect(can(clientCtx, 'organizations', 'read')).toBe(false);
    expect(can(clientCtx, 'organizations', 'mutate')).toBe(false);
    expect(can(clientCtx, 'users', 'read')).toBe(false);
    expect(can(clientCtx, 'invitations', 'read')).toBe(false);
    expect(can(clientCtx, 'assets', 'read')).toBe(true);
    expect(can(clientCtx, 'tickets', 'read')).toBe(true);
    expect(can(clientCtx, 'maintenance', 'read')).toBe(true);
    expect(can(clientCtx, 'audit', 'read')).toBe(true);
    expect(can(clientCtx, 'profile', 'read')).toBe(true);
  });

  it('evalúa MSP_TECHNICIAN, CLIENT_ADMIN y CLIENT_USER según matriz del backend', () => {
    const techCtx = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('MSP', 'MSP_TECHNICIAN'),
    });
    expect(can(techCtx, 'dashboard', 'read')).toBe(true);
    expect(can(techCtx, 'assets', 'read')).toBe(true);
    expect(can(techCtx, 'tickets', 'read')).toBe(true);
    expect(can(techCtx, 'maintenance', 'read')).toBe(true);
    expect(can(techCtx, 'organizations', 'read')).toBe(false);
    expect(can(techCtx, 'users', 'read')).toBe(false);
    expect(can(techCtx, 'invitations', 'read')).toBe(false);
    expect(can(techCtx, 'audit', 'read')).toBe(false);

    const clientAdminCtx = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('CLIENT', 'CLIENT_ADMIN'),
    });
    expect(can(clientAdminCtx, 'dashboard', 'read')).toBe(true);
    expect(can(clientAdminCtx, 'users', 'read')).toBe(true);
    expect(can(clientAdminCtx, 'invitations', 'read')).toBe(true);
    expect(can(clientAdminCtx, 'assets', 'read')).toBe(true);
    expect(can(clientAdminCtx, 'tickets', 'read')).toBe(true);
    expect(can(clientAdminCtx, 'maintenance', 'read')).toBe(true);
    expect(can(clientAdminCtx, 'audit', 'read')).toBe(true);
    expect(can(clientAdminCtx, 'organizations', 'read')).toBe(false);

    const clientUserCtx = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('CLIENT', 'CLIENT_USER'),
    });
    expect(can(clientUserCtx, 'dashboard', 'read')).toBe(true);
    expect(can(clientUserCtx, 'assets', 'read')).toBe(true);
    expect(can(clientUserCtx, 'tickets', 'read')).toBe(true);
    expect(can(clientUserCtx, 'maintenance', 'read')).toBe(true);
    expect(can(clientUserCtx, 'organizations', 'read')).toBe(false);
    expect(can(clientUserCtx, 'users', 'read')).toBe(false);
    expect(can(clientUserCtx, 'invitations', 'read')).toBe(false);
    expect(can(clientUserCtx, 'audit', 'read')).toBe(false);
  });

  it('maneja targetOrganization SUSPENDED bloqueando mutate y habilitando reactivate/delete según rol autorizado (SPEC 04)', () => {
    const mspOnSuspendedClient = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
      },
      {
        id: 'client-suspended',
        type: 'CLIENT',
        status: 'SUSPENDED',
      },
    );

    expect(mspOnSuspendedClient.scope).toBe('MSP');
    expect(can(mspOnSuspendedClient, 'organizations', 'read')).toBe(true);
    expect(can(mspOnSuspendedClient, 'organizations', 'create')).toBe(true);
    expect(can(mspOnSuspendedClient, 'organizations', 'edit')).toBe(true);
    expect(can(mspOnSuspendedClient, 'organizations', 'suspend')).toBe(false);
    expect(can(mspOnSuspendedClient, 'organizations', 'mutate')).toBe(false);
    expect(can(mspOnSuspendedClient, 'organizations', 'reactivate')).toBe(true);
    expect(can(mspOnSuspendedClient, 'organizations', 'delete')).toBe(true);

    // MSP_ADMIN nunca puede suspend, reactivate ni delete su propia MSP, pero sí edit
    const mspOnOwnMsp = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
      },
      {
        id: 'org-msp',
        type: 'MSP',
        status: 'ACTIVE',
      },
    );
    expect(can(mspOnOwnMsp, 'organizations', 'create')).toBe(true);
    expect(can(mspOnOwnMsp, 'organizations', 'edit')).toBe(true);
    expect(can(mspOnOwnMsp, 'organizations', 'suspend')).toBe(false);
    expect(can(mspOnOwnMsp, 'organizations', 'mutate')).toBe(true);
    expect(can(mspOnOwnMsp, 'organizations', 'reactivate')).toBe(false);
    expect(can(mspOnOwnMsp, 'organizations', 'delete')).toBe(false);

    // MSP_ADMIN sobre MSP SUSPENDED (defensivo)
    const mspOnOwnSuspendedMsp = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
      },
      {
        id: 'org-msp',
        type: 'MSP',
        status: 'SUSPENDED',
      },
    );
    expect(can(mspOnOwnSuspendedMsp, 'organizations', 'edit')).toBe(true);
    expect(can(mspOnOwnSuspendedMsp, 'organizations', 'suspend')).toBe(false);
    expect(can(mspOnOwnSuspendedMsp, 'organizations', 'reactivate')).toBe(
      false,
    );
    expect(can(mspOnOwnSuspendedMsp, 'organizations', 'delete')).toBe(false);
    expect(can(mspOnOwnSuspendedMsp, 'organizations', 'mutate')).toBe(false);

    // PLATFORM_ADMIN sobre MSP SUSPENDED
    const platformOnSuspendedMsp = buildPermissionContext(
      {
        status: 'authenticated',
        user: platformUser,
        activeOrganization: null,
      },
      {
        id: 'org-msp-suspended',
        type: 'MSP',
        status: 'SUSPENDED',
      },
    );
    expect(can(platformOnSuspendedMsp, 'organizations', 'read')).toBe(true);
    expect(can(platformOnSuspendedMsp, 'organizations', 'create')).toBe(true);
    expect(can(platformOnSuspendedMsp, 'organizations', 'edit')).toBe(true);
    expect(can(platformOnSuspendedMsp, 'organizations', 'suspend')).toBe(false);
    expect(can(platformOnSuspendedMsp, 'organizations', 'mutate')).toBe(false);
    expect(can(platformOnSuspendedMsp, 'organizations', 'reactivate')).toBe(
      true,
    );
    expect(can(platformOnSuspendedMsp, 'organizations', 'delete')).toBe(true);
  });

  it('evalúa la matriz completa de OrganizationAction para PLATFORM_ADMIN, MSP_ADMIN y roles denegados (SPEC 13)', () => {
    const platformNoTarget = buildPermissionContext({
      status: 'authenticated',
      user: platformUser,
      activeOrganization: null,
    });
    expect(can(platformNoTarget, 'organizations', 'read')).toBe(true);
    expect(can(platformNoTarget, 'organizations', 'create')).toBe(true);
    expect(can(platformNoTarget, 'organizations', 'edit')).toBe(false);
    expect(can(platformNoTarget, 'organizations', 'suspend')).toBe(false);
    expect(can(platformNoTarget, 'organizations', 'reactivate')).toBe(false);
    expect(can(platformNoTarget, 'organizations', 'delete')).toBe(false);
    expect(can(platformNoTarget, 'organizations', 'mutate')).toBe(true);

    const platformActiveMsp = buildPermissionContext(
      { status: 'authenticated', user: platformUser, activeOrganization: null },
      { id: 'msp-1', type: 'MSP', status: 'ACTIVE' },
    );
    expect(can(platformActiveMsp, 'organizations', 'edit')).toBe(true);
    expect(can(platformActiveMsp, 'organizations', 'suspend')).toBe(true);
    expect(can(platformActiveMsp, 'organizations', 'reactivate')).toBe(false);
    expect(can(platformActiveMsp, 'organizations', 'delete')).toBe(true);

    const platformOnClient = buildPermissionContext(
      { status: 'authenticated', user: platformUser, activeOrganization: null },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(platformOnClient, 'organizations', 'read')).toBe(true);
    expect(can(platformOnClient, 'organizations', 'create')).toBe(true);
    expect(can(platformOnClient, 'organizations', 'edit')).toBe(false);
    expect(can(platformOnClient, 'organizations', 'suspend')).toBe(false);
    expect(can(platformOnClient, 'organizations', 'reactivate')).toBe(false);
    expect(can(platformOnClient, 'organizations', 'delete')).toBe(false);
    expect(can(platformOnClient, 'organizations', 'mutate')).toBe(false);

    const mspNoTarget = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
    });
    expect(can(mspNoTarget, 'organizations', 'read')).toBe(true);
    expect(can(mspNoTarget, 'organizations', 'create')).toBe(true);
    expect(can(mspNoTarget, 'organizations', 'edit')).toBe(false);
    expect(can(mspNoTarget, 'organizations', 'suspend')).toBe(false);
    expect(can(mspNoTarget, 'organizations', 'reactivate')).toBe(false);
    expect(can(mspNoTarget, 'organizations', 'delete')).toBe(false);
    expect(can(mspNoTarget, 'organizations', 'mutate')).toBe(true);

    const mspActiveClient = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
      },
      { id: 'cli-active', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(mspActiveClient, 'organizations', 'edit')).toBe(true);
    expect(can(mspActiveClient, 'organizations', 'suspend')).toBe(true);
    expect(can(mspActiveClient, 'organizations', 'reactivate')).toBe(false);
    expect(can(mspActiveClient, 'organizations', 'delete')).toBe(true);
    expect(can(mspActiveClient, 'organizations', 'mutate')).toBe(true);

    const mspInClientScope = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('CLIENT', 'MSP_ADMIN'),
      },
      { id: 'cli-active', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(mspInClientScope, 'organizations', 'read')).toBe(false);
    expect(can(mspInClientScope, 'organizations', 'create')).toBe(false);
    expect(can(mspInClientScope, 'organizations', 'edit')).toBe(false);
    expect(can(mspInClientScope, 'organizations', 'suspend')).toBe(false);
    expect(can(mspInClientScope, 'organizations', 'reactivate')).toBe(false);
    expect(can(mspInClientScope, 'organizations', 'delete')).toBe(false);
  });

  it('impide a MSP_ADMIN editar o mutar otra MSP distinta a su organización activa (aislamiento multi-tenant)', () => {
    const activeMsp = makeOrg('MSP', 'MSP_ADMIN');

    const ownMspCtx = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: activeMsp,
      },
      { id: activeMsp.id, type: 'MSP', status: 'ACTIVE' },
    );
    expect(ownMspCtx.organizationId).toBe(activeMsp.id);
    expect(can(ownMspCtx, 'organizations', 'edit')).toBe(true);
    expect(can(ownMspCtx, 'organizations', 'mutate')).toBe(true);
    expect(can(ownMspCtx, 'organizations', 'suspend')).toBe(false);
    expect(can(ownMspCtx, 'organizations', 'reactivate')).toBe(false);
    expect(can(ownMspCtx, 'organizations', 'delete')).toBe(false);

    const foreignActiveMspCtx = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: activeMsp,
      },
      { id: 'org-other-msp', type: 'MSP', status: 'ACTIVE' },
    );
    expect(can(foreignActiveMspCtx, 'organizations', 'edit')).toBe(false);
    expect(can(foreignActiveMspCtx, 'organizations', 'mutate')).toBe(false);
    expect(can(foreignActiveMspCtx, 'organizations', 'suspend')).toBe(false);
    expect(can(foreignActiveMspCtx, 'organizations', 'reactivate')).toBe(false);
    expect(can(foreignActiveMspCtx, 'organizations', 'delete')).toBe(false);

    const foreignSuspendedMspCtx = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: activeMsp,
      },
      { id: 'org-other-msp', type: 'MSP', status: 'SUSPENDED' },
    );
    expect(can(foreignSuspendedMspCtx, 'organizations', 'edit')).toBe(false);
    expect(can(foreignSuspendedMspCtx, 'organizations', 'mutate')).toBe(false);
    expect(can(foreignSuspendedMspCtx, 'organizations', 'suspend')).toBe(false);
    expect(can(foreignSuspendedMspCtx, 'organizations', 'reactivate')).toBe(
      false,
    );
    expect(can(foreignSuspendedMspCtx, 'organizations', 'delete')).toBe(false);
  });
});
