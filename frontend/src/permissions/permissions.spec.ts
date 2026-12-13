import { describe, expect, it } from 'vitest';
import type { OrganizationOption, UserSummary } from '@/api/generated';
import {
  buildPermissionContext,
  can,
  canAddInternalNoteOnTicket,
  canAssignAsset,
  canCommentOnTicket,
  canDeleteMaintenanceTask,
  canDeleteTicket,
  canEditMaintenanceTask,
  canEditTicket,
  canManageUser,
  canRevokeInvitation,
  canTransitionTicketAsClient,
  canViewMaintenanceTask,
  canViewTicket,
  type MaintenancePermissionSubject,
  type PermissionResource,
  type TicketPermissionSubject,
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

describe('permissions de assets (SPEC 15)', () => {
  it('PLATFORM_ADMIN no accede a assets en ningún contexto', () => {
    const ctx = buildPermissionContext(
      { status: 'authenticated', user: platformUser, activeOrganization: null },
      { id: 'msp-1', type: 'MSP', status: 'ACTIVE' },
    );
    expect(can(ctx, 'assets', 'read')).toBe(false);
    expect(can(ctx, 'assets', 'create')).toBe(false);
    expect(can(ctx, 'assets', 'edit')).toBe(false);
    expect(can(ctx, 'assets', 'delete')).toBe(false);
  });

  it('MSP_ADMIN en sesión MSP: sin target solo read; target CLIENT ACTIVE permite CRUD; SUSPENDED solo read', () => {
    const noTarget = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
    });
    expect(can(noTarget, 'assets', 'read')).toBe(true);
    expect(can(noTarget, 'assets', 'create')).toBe(false);
    expect(can(noTarget, 'assets', 'edit')).toBe(false);
    expect(can(noTarget, 'assets', 'delete')).toBe(false);

    const clientActive = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(clientActive, 'assets', 'read')).toBe(true);
    expect(can(clientActive, 'assets', 'create')).toBe(true);
    expect(can(clientActive, 'assets', 'edit')).toBe(true);
    expect(can(clientActive, 'assets', 'delete')).toBe(true);

    const clientSuspended = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'SUSPENDED' },
    );
    expect(can(clientSuspended, 'assets', 'read')).toBe(true);
    expect(can(clientSuspended, 'assets', 'create')).toBe(false);
    expect(can(clientSuspended, 'assets', 'edit')).toBe(false);
    expect(can(clientSuspended, 'assets', 'delete')).toBe(false);
  });

  it('un target CLIENT con estado no verificado (null) sigue la matriz normal de permisos por rol', () => {
    const unknownStatus = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: null },
    );
    expect(can(unknownStatus, 'assets', 'read')).toBe(true);
    expect(can(unknownStatus, 'assets', 'create')).toBe(true);
    expect(can(unknownStatus, 'assets', 'edit')).toBe(true);
    expect(can(unknownStatus, 'assets', 'delete')).toBe(true);
  });

  it('MSP_TECHNICIAN en sesión MSP: sin target solo read; CLIENT ACTIVE crea/edita sin borrar', () => {
    const noTarget = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('MSP', 'MSP_TECHNICIAN'),
    });
    expect(can(noTarget, 'assets', 'read')).toBe(true);
    expect(can(noTarget, 'assets', 'delete')).toBe(false);

    const clientActive = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_TECHNICIAN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(clientActive, 'assets', 'create')).toBe(true);
    expect(can(clientActive, 'assets', 'edit')).toBe(true);
    expect(can(clientActive, 'assets', 'delete')).toBe(false);
  });

  it('CLIENT_ADMIN sobre su CLIENT: sin target solo read; ACTIVE CRUD', () => {
    const noTarget = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('CLIENT', 'CLIENT_ADMIN'),
    });
    expect(can(noTarget, 'assets', 'read')).toBe(true);
    expect(can(noTarget, 'assets', 'create')).toBe(false);

    const active = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('CLIENT', 'CLIENT_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(active, 'assets', 'create')).toBe(true);
    expect(can(active, 'assets', 'edit')).toBe(true);
    expect(can(active, 'assets', 'delete')).toBe(true);
  });

  it('CLIENT_USER solo lectura en CLIENT ACTIVE', () => {
    const active = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('CLIENT', 'CLIENT_USER'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(active, 'assets', 'read')).toBe(true);
    expect(can(active, 'assets', 'create')).toBe(false);
    expect(can(active, 'assets', 'edit')).toBe(false);
    expect(can(active, 'assets', 'delete')).toBe(false);
  });

  it('canAssignAsset requiere assets.edit y users.read (MSP_ADMIN MSP sí, MSP_TECHNICIAN no)', () => {
    const mspAdminActive = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(canAssignAsset(mspAdminActive)).toBe(true);

    const mspTechActive = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_TECHNICIAN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(canAssignAsset(mspTechActive)).toBe(false);
  });
});

describe('permissions de usuarios (SPEC 14)', () => {
  it('PLATFORM_ADMIN no accede a usuarios en ningún contexto', () => {
    const ctx = buildPermissionContext(
      { status: 'authenticated', user: platformUser, activeOrganization: null },
      { id: 'msp-1', type: 'MSP', status: 'ACTIVE' },
    );
    expect(can(ctx, 'users', 'read')).toBe(false);
    expect(can(ctx, 'users', 'updateMembership')).toBe(false);
    expect(can(ctx, 'users', 'delete')).toBe(false);
  });

  it('MSP_ADMIN con targetOrganization null solo lee (nav/ruta)', () => {
    const ctx = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
    });
    expect(can(ctx, 'users', 'read')).toBe(true);
    expect(can(ctx, 'users', 'updateMembership')).toBe(false);
    expect(can(ctx, 'users', 'delete')).toBe(false);
  });

  it('MSP_ADMIN muta sobre MSP/CLIENT activos y solo lee sobre SUSPENDED', () => {
    const ownMsp = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
      },
      { id: 'org-msp', type: 'MSP', status: 'ACTIVE' },
    );
    expect(can(ownMsp, 'users', 'read')).toBe(true);
    expect(can(ownMsp, 'users', 'updateMembership')).toBe(true);
    expect(can(ownMsp, 'users', 'delete')).toBe(true);

    const clientActive = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(clientActive, 'users', 'updateMembership')).toBe(true);
    expect(can(clientActive, 'users', 'delete')).toBe(true);

    const clientSuspended = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
      },
      { id: 'cli-2', type: 'CLIENT', status: 'SUSPENDED' },
    );
    expect(can(clientSuspended, 'users', 'read')).toBe(true);
    expect(can(clientSuspended, 'users', 'updateMembership')).toBe(false);
    expect(can(clientSuspended, 'users', 'delete')).toBe(false);
  });

  it('MSP_ADMIN en sesión CLIENT no accede a usuarios', () => {
    const ctx = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('CLIENT', 'MSP_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(ctx, 'users', 'read')).toBe(false);
    expect(can(ctx, 'users', 'updateMembership')).toBe(false);
    expect(can(ctx, 'users', 'delete')).toBe(false);
  });

  it('CLIENT_ADMIN con target null solo lee; CLIENT activo muta; SUSPENDED solo lee', () => {
    const noTarget = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('CLIENT', 'CLIENT_ADMIN'),
    });
    expect(can(noTarget, 'users', 'read')).toBe(true);
    expect(can(noTarget, 'users', 'updateMembership')).toBe(false);
    expect(can(noTarget, 'users', 'delete')).toBe(false);

    const active = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('CLIENT', 'CLIENT_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(active, 'users', 'updateMembership')).toBe(true);
    expect(can(active, 'users', 'delete')).toBe(true);

    const suspended = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('CLIENT', 'CLIENT_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'SUSPENDED' },
    );
    expect(can(suspended, 'users', 'read')).toBe(true);
    expect(can(suspended, 'users', 'updateMembership')).toBe(false);
    expect(can(suspended, 'users', 'delete')).toBe(false);
  });

  it('roles no autorizados no acceden a usuarios', () => {
    const tech = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('MSP', 'MSP_TECHNICIAN'),
    });
    expect(can(tech, 'users', 'read')).toBe(false);
    expect(can(tech, 'users', 'updateMembership')).toBe(false);

    const clientUser = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('CLIENT', 'CLIENT_USER'),
    });
    expect(can(clientUser, 'users', 'read')).toBe(false);
  });
});

describe('permissions de invitaciones (SPEC 14)', () => {
  it('PLATFORM_ADMIN: nav solo lectura; MSP activa muta; MSP suspendida solo lee; CLIENT denegada', () => {
    const noTarget = buildPermissionContext({
      status: 'authenticated',
      user: platformUser,
      activeOrganization: null,
    });
    expect(can(noTarget, 'invitations', 'read')).toBe(true);
    expect(can(noTarget, 'invitations', 'create')).toBe(false);
    expect(can(noTarget, 'invitations', 'revoke')).toBe(false);

    const mspActive = buildPermissionContext(
      { status: 'authenticated', user: platformUser, activeOrganization: null },
      { id: 'msp-1', type: 'MSP', status: 'ACTIVE' },
    );
    expect(can(mspActive, 'invitations', 'read')).toBe(true);
    expect(can(mspActive, 'invitations', 'create')).toBe(true);
    expect(can(mspActive, 'invitations', 'revoke')).toBe(true);

    const mspSuspended = buildPermissionContext(
      { status: 'authenticated', user: platformUser, activeOrganization: null },
      { id: 'msp-1', type: 'MSP', status: 'SUSPENDED' },
    );
    expect(can(mspSuspended, 'invitations', 'read')).toBe(true);
    expect(can(mspSuspended, 'invitations', 'create')).toBe(false);
    expect(can(mspSuspended, 'invitations', 'revoke')).toBe(false);

    const clientTarget = buildPermissionContext(
      { status: 'authenticated', user: platformUser, activeOrganization: null },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(clientTarget, 'invitations', 'read')).toBe(false);
    expect(can(clientTarget, 'invitations', 'create')).toBe(false);
    expect(can(clientTarget, 'invitations', 'revoke')).toBe(false);
  });

  it('MSP_ADMIN: nav solo lectura; target activo muta; suspendido solo lee', () => {
    const noTarget = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
    });
    expect(can(noTarget, 'invitations', 'read')).toBe(true);
    expect(can(noTarget, 'invitations', 'create')).toBe(false);
    expect(can(noTarget, 'invitations', 'revoke')).toBe(false);

    const active = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(active, 'invitations', 'create')).toBe(true);
    expect(can(active, 'invitations', 'revoke')).toBe(true);

    const suspended = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'SUSPENDED' },
    );
    expect(can(suspended, 'invitations', 'read')).toBe(true);
    expect(can(suspended, 'invitations', 'create')).toBe(false);
    expect(can(suspended, 'invitations', 'revoke')).toBe(false);
  });

  it('CLIENT_ADMIN: nav solo lectura; CLIENT activo muta; suspendido solo lee', () => {
    const noTarget = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('CLIENT', 'CLIENT_ADMIN'),
    });
    expect(can(noTarget, 'invitations', 'read')).toBe(true);
    expect(can(noTarget, 'invitations', 'create')).toBe(false);
    expect(can(noTarget, 'invitations', 'revoke')).toBe(false);

    const active = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('CLIENT', 'CLIENT_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(active, 'invitations', 'create')).toBe(true);
    expect(can(active, 'invitations', 'revoke')).toBe(true);

    const suspended = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('CLIENT', 'CLIENT_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'SUSPENDED' },
    );
    expect(can(suspended, 'invitations', 'create')).toBe(false);
    expect(can(suspended, 'invitations', 'revoke')).toBe(false);
  });

  it('roles no autorizados no acceden a invitaciones', () => {
    const tech = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('MSP', 'MSP_TECHNICIAN'),
    });
    expect(can(tech, 'invitations', 'read')).toBe(false);

    const clientUser = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('CLIENT', 'CLIENT_USER'),
    });
    expect(can(clientUser, 'invitations', 'read')).toBe(false);
  });
});

describe('helpers por fila (SPEC 14)', () => {
  const mspActiveCtx = buildPermissionContext(
    {
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
    },
    { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
  );
  const clientActiveCtx = buildPermissionContext(
    {
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('CLIENT', 'CLIENT_ADMIN'),
    },
    { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
  );
  const platformMspCtx = buildPermissionContext(
    { status: 'authenticated', user: platformUser, activeOrganization: null },
    { id: 'msp-1', type: 'MSP', status: 'ACTIVE' },
  );
  const noTargetCtx = buildPermissionContext({
    status: 'authenticated',
    user: tenantUser,
    activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
  });

  it('canManageUser: CLIENT_ADMIN solo gestiona CLIENT_USER', () => {
    expect(
      canManageUser(clientActiveCtx, 'CLIENT_USER', 'updateMembership'),
    ).toBe(true);
    expect(canManageUser(clientActiveCtx, 'CLIENT_USER', 'delete')).toBe(true);
    expect(
      canManageUser(clientActiveCtx, 'CLIENT_ADMIN', 'updateMembership'),
    ).toBe(false);
    expect(canManageUser(clientActiveCtx, 'MSP_ADMIN', 'delete')).toBe(false);
  });

  it('canManageUser: MSP_ADMIN gestiona cualquier rol con target activo y nada sin target', () => {
    expect(canManageUser(mspActiveCtx, 'CLIENT_USER', 'updateMembership')).toBe(
      true,
    );
    expect(canManageUser(mspActiveCtx, 'CLIENT_ADMIN', 'delete')).toBe(true);
    expect(canManageUser(noTargetCtx, 'MSP_ADMIN', 'updateMembership')).toBe(
      false,
    );
    expect(canManageUser(noTargetCtx, 'MSP_ADMIN', 'delete')).toBe(false);
  });

  it('canRevokeInvitation: PLATFORM_ADMIN solo revoca MSP_ADMIN', () => {
    expect(canRevokeInvitation(platformMspCtx, 'MSP_ADMIN')).toBe(true);
    expect(canRevokeInvitation(platformMspCtx, 'CLIENT_USER')).toBe(false);
  });

  it('canRevokeInvitation: CLIENT_ADMIN solo revoca CLIENT_USER', () => {
    expect(canRevokeInvitation(clientActiveCtx, 'CLIENT_USER')).toBe(true);
    expect(canRevokeInvitation(clientActiveCtx, 'CLIENT_ADMIN')).toBe(false);
  });

  it('canRevokeInvitation: MSP_ADMIN revoca cualquier rol con target activo y nada sin target', () => {
    expect(canRevokeInvitation(mspActiveCtx, 'CLIENT_USER')).toBe(true);
    expect(canRevokeInvitation(mspActiveCtx, 'MSP_TECHNICIAN')).toBe(true);
    expect(canRevokeInvitation(noTargetCtx, 'CLIENT_USER')).toBe(false);
  });

  it('canManageUser/canRevokeInvitation respetan organización SUSPENDED', () => {
    const suspended = buildPermissionContext(
      {
        status: 'authenticated',
        user: tenantUser,
        activeOrganization: makeOrg('MSP', 'MSP_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'SUSPENDED' },
    );
    expect(canManageUser(suspended, 'CLIENT_USER', 'delete')).toBe(false);
    expect(canRevokeInvitation(suspended, 'CLIENT_USER')).toBe(false);
  });
});

describe('tickets RBAC (SPEC 16)', () => {
  const mspUser = {
    id: 'user-msp-1',
    email: 'msp@nexoit.test',
    fullName: 'Técnico MSP',
    platformRole: null,
  };
  const clientUser = {
    id: 'user-cli-1',
    email: 'user@cliente.test',
    fullName: 'Usuario Cliente',
    platformRole: null,
  };
  const platformUser = {
    id: 'user-plat-1',
    email: 'platform@nexoit.test',
    fullName: 'Admin Plataforma',
    platformRole: 'PLATFORM_ADMIN' as const,
  };

  const makeOrg = (
    id: string,
    type: 'MSP' | 'CLIENT',
    role: 'MSP_ADMIN' | 'MSP_TECHNICIAN' | 'CLIENT_ADMIN' | 'CLIENT_USER',
  ) => ({
    id,
    name: `Org ${id}`,
    slug: id,
    type,
    mspId: type === 'MSP' ? id : 'msp-1',
    role,
  });

  const makeTicket = (
    overrides?: Partial<TicketPermissionSubject>,
  ): TicketPermissionSubject => ({
    organizationId: 'cli-1',
    organization: { id: 'cli-1', status: 'ACTIVE' },
    status: 'OPEN',
    requesterId: 'user-cli-1',
    ...overrides,
  });

  it('deniega todo acceso a PLATFORM_ADMIN y usuarios no autenticados', () => {
    const platformCtx = buildPermissionContext({
      status: 'authenticated',
      user: platformUser,
      activeOrganization: null,
    });
    expect(can(platformCtx, 'tickets', 'read')).toBe(false);
    expect(can(platformCtx, 'tickets', 'create')).toBe(false);
    expect(canViewTicket(platformCtx, makeTicket(), 'user-plat-1')).toBe(false);

    const anonCtx = buildPermissionContext({
      status: 'unauthenticated',
      user: null,
      activeOrganization: null,
    });
    expect(can(anonCtx, 'tickets', 'read')).toBe(false);
    expect(canViewTicket(anonCtx, makeTicket(), null)).toBe(false);
  });

  it('evalúa la matriz de acciones para MSP_ADMIN y MSP_TECHNICIAN', () => {
    const mspAdmin = buildPermissionContext(
      {
        status: 'authenticated',
        user: mspUser,
        activeOrganization: makeOrg('msp-1', 'MSP', 'MSP_ADMIN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(mspAdmin, 'tickets', 'read')).toBe(true);
    expect(can(mspAdmin, 'tickets', 'create')).toBe(true);
    expect(can(mspAdmin, 'tickets', 'edit')).toBe(true);
    expect(can(mspAdmin, 'tickets', 'delete')).toBe(true);
    expect(can(mspAdmin, 'tickets', 'comment')).toBe(true);
    expect(can(mspAdmin, 'tickets', 'internalNote')).toBe(true);
    expect(can(mspAdmin, 'tickets', 'clientTransition')).toBe(false);

    const mspTech = buildPermissionContext(
      {
        status: 'authenticated',
        user: mspUser,
        activeOrganization: makeOrg('msp-1', 'MSP', 'MSP_TECHNICIAN'),
      },
      { id: 'cli-1', type: 'CLIENT', status: 'ACTIVE' },
    );
    expect(can(mspTech, 'tickets', 'edit')).toBe(true);
    expect(can(mspTech, 'tickets', 'internalNote')).toBe(true);
    expect(can(mspTech, 'tickets', 'delete')).toBe(false);
  });

  it('bloquea a CLIENT_USER sobre tickets ajenos o de otra organización incluso con TicketResponse en memoria', () => {
    const clientUserCtx = buildPermissionContext({
      status: 'authenticated',
      user: clientUser,
      activeOrganization: makeOrg('cli-1', 'CLIENT', 'CLIENT_USER'),
    });

    const ownResolved = makeTicket({
      status: 'RESOLVED',
      requesterId: 'user-cli-1',
    });
    expect(canViewTicket(clientUserCtx, ownResolved, 'user-cli-1')).toBe(true);
    expect(canCommentOnTicket(clientUserCtx, ownResolved, 'user-cli-1')).toBe(
      true,
    );
    expect(
      canTransitionTicketAsClient(clientUserCtx, ownResolved, 'user-cli-1'),
    ).toBe(true);
    expect(canEditTicket(clientUserCtx, ownResolved, 'user-cli-1')).toBe(false);
    expect(canDeleteTicket(clientUserCtx, ownResolved, 'user-cli-1')).toBe(
      false,
    );
    expect(
      canAddInternalNoteOnTicket(clientUserCtx, ownResolved, 'user-cli-1'),
    ).toBe(false);

    const foreignUserTicket = makeTicket({
      status: 'RESOLVED',
      requesterId: 'other-user',
    });
    expect(canViewTicket(clientUserCtx, foreignUserTicket, 'user-cli-1')).toBe(
      false,
    );
    expect(
      canCommentOnTicket(clientUserCtx, foreignUserTicket, 'user-cli-1'),
    ).toBe(false);
    expect(
      canTransitionTicketAsClient(
        clientUserCtx,
        foreignUserTicket,
        'user-cli-1',
      ),
    ).toBe(false);

    const nullRequesterTicket = makeTicket({
      status: 'RESOLVED',
      requesterId: null,
    });
    expect(
      canViewTicket(clientUserCtx, nullRequesterTicket, 'user-cli-1'),
    ).toBe(false);
    expect(
      canCommentOnTicket(clientUserCtx, nullRequesterTicket, 'user-cli-1'),
    ).toBe(false);

    const otherOrgTicket = makeTicket({
      organizationId: 'cli-2',
      organization: { id: 'cli-2', status: 'ACTIVE' },
      status: 'RESOLVED',
      requesterId: 'user-cli-1',
    });
    expect(canViewTicket(clientUserCtx, otherOrgTicket, 'user-cli-1')).toBe(
      false,
    );
    expect(
      canTransitionTicketAsClient(clientUserCtx, otherOrgTicket, 'user-cli-1'),
    ).toBe(false);
  });

  it('bloquea mutaciones en estado CLOSED y en organizaciones SUSPENDED', () => {
    const mspAdminCtx = buildPermissionContext({
      status: 'authenticated',
      user: mspUser,
      activeOrganization: makeOrg('msp-1', 'MSP', 'MSP_ADMIN'),
    });

    const closedTicket = makeTicket({ status: 'CLOSED' });
    expect(canViewTicket(mspAdminCtx, closedTicket, 'user-msp-1')).toBe(true);
    expect(canEditTicket(mspAdminCtx, closedTicket, 'user-msp-1')).toBe(false);
    expect(canCommentOnTicket(mspAdminCtx, closedTicket, 'user-msp-1')).toBe(
      false,
    );
    expect(
      canAddInternalNoteOnTicket(mspAdminCtx, closedTicket, 'user-msp-1'),
    ).toBe(false);
    expect(canDeleteTicket(mspAdminCtx, closedTicket, 'user-msp-1')).toBe(true);

    const suspendedTicket = makeTicket({
      organization: { id: 'cli-1', status: 'SUSPENDED' },
      status: 'OPEN',
    });
    expect(canViewTicket(mspAdminCtx, suspendedTicket, 'user-msp-1')).toBe(
      true,
    );
    expect(canEditTicket(mspAdminCtx, suspendedTicket, 'user-msp-1')).toBe(
      false,
    );
    expect(canDeleteTicket(mspAdminCtx, suspendedTicket, 'user-msp-1')).toBe(
      false,
    );
    expect(canCommentOnTicket(mspAdminCtx, suspendedTicket, 'user-msp-1')).toBe(
      false,
    );
  });
});

describe('permissions RBAC de mantenimiento preventivo (SPEC 17)', () => {
  const mspUser: UserSummary = {
    id: 'user-msp-1',
    email: 'msp@nexoit.local',
    fullName: 'MSP User',
    platformRole: null,
  };

  function makeOrg(
    id: string,
    type: OrganizationOption['type'],
    role: OrganizationOption['role'],
  ): OrganizationOption {
    return {
      id,
      name: `Org ${id}`,
      slug: id,
      type,
      mspId: type === 'CLIENT' ? 'msp-1' : null,
      role,
    };
  }

  function makeTask(
    overrides: Partial<MaintenancePermissionSubject> = {},
  ): MaintenancePermissionSubject {
    return {
      organizationId: 'cli-1',
      organization: { id: 'cli-1', status: 'ACTIVE' },
      status: 'SCHEDULED',
      ...overrides,
    };
  }

  it('deniega todo acceso a PLATFORM_ADMIN y sesión NONE', () => {
    const platCtx = buildPermissionContext({
      status: 'authenticated',
      user: platformUser,
      activeOrganization: null,
    });
    expect(can(platCtx, 'maintenance', 'read')).toBe(false);
    expect(can(platCtx, 'maintenance', 'create')).toBe(false);
    expect(can(platCtx, 'maintenance', 'edit')).toBe(false);
    expect(can(platCtx, 'maintenance', 'delete')).toBe(false);
    expect(canViewMaintenanceTask(platCtx, makeTask())).toBe(false);
  });

  it('permite read/create/edit a MSP_ADMIN y MSP_TECHNICIAN, y delete solo a MSP_ADMIN', () => {
    const adminCtx = buildPermissionContext({
      status: 'authenticated',
      user: mspUser,
      activeOrganization: makeOrg('msp-1', 'MSP', 'MSP_ADMIN'),
    });
    const techCtx = buildPermissionContext({
      status: 'authenticated',
      user: mspUser,
      activeOrganization: makeOrg('msp-1', 'MSP', 'MSP_TECHNICIAN'),
    });

    expect(can(adminCtx, 'maintenance', 'create')).toBe(true);
    expect(can(techCtx, 'maintenance', 'create')).toBe(true);

    const activeTask = makeTask();
    expect(canViewMaintenanceTask(adminCtx, activeTask)).toBe(true);
    expect(canEditMaintenanceTask(adminCtx, activeTask)).toBe(true);
    expect(canDeleteMaintenanceTask(adminCtx, activeTask)).toBe(true);

    expect(canViewMaintenanceTask(techCtx, activeTask)).toBe(true);
    expect(canEditMaintenanceTask(techCtx, activeTask)).toBe(true);
    expect(canDeleteMaintenanceTask(techCtx, activeTask)).toBe(false);
  });

  it('restringe CLIENT_ADMIN y CLIENT_USER a solo lectura en su propia organización', () => {
    const clientAdminCtx = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('cli-1', 'CLIENT', 'CLIENT_ADMIN'),
    });
    const clientUserCtx = buildPermissionContext({
      status: 'authenticated',
      user: tenantUser,
      activeOrganization: makeOrg('cli-1', 'CLIENT', 'CLIENT_USER'),
    });

    expect(can(clientAdminCtx, 'maintenance', 'read')).toBe(true);
    expect(can(clientAdminCtx, 'maintenance', 'create')).toBe(false);
    expect(can(clientUserCtx, 'maintenance', 'read')).toBe(true);
    expect(can(clientUserCtx, 'maintenance', 'create')).toBe(false);

    const ownTask = makeTask({ organizationId: 'cli-1' });
    const otherTask = makeTask({
      organizationId: 'cli-2',
      organization: { id: 'cli-2', status: 'ACTIVE' },
    });

    expect(canViewMaintenanceTask(clientAdminCtx, ownTask)).toBe(true);
    expect(canViewMaintenanceTask(clientUserCtx, ownTask)).toBe(true);
    expect(canEditMaintenanceTask(clientAdminCtx, ownTask)).toBe(false);
    expect(canDeleteMaintenanceTask(clientAdminCtx, ownTask)).toBe(false);
    expect(canEditMaintenanceTask(clientUserCtx, ownTask)).toBe(false);
    expect(canDeleteMaintenanceTask(clientUserCtx, ownTask)).toBe(false);

    expect(canViewMaintenanceTask(clientAdminCtx, otherTask)).toBe(false);
    expect(canViewMaintenanceTask(clientUserCtx, otherTask)).toBe(false);
  });

  it('bloquea edición en COMPLETED/CANCELLED y toda mutación en organizaciones SUSPENDED', () => {
    const adminCtx = buildPermissionContext({
      status: 'authenticated',
      user: mspUser,
      activeOrganization: makeOrg('msp-1', 'MSP', 'MSP_ADMIN'),
    });

    const completedTask = makeTask({ status: 'COMPLETED' });
    expect(canViewMaintenanceTask(adminCtx, completedTask)).toBe(true);
    expect(canEditMaintenanceTask(adminCtx, completedTask)).toBe(false);
    expect(canDeleteMaintenanceTask(adminCtx, completedTask)).toBe(true);

    const cancelledTask = makeTask({ status: 'CANCELLED' });
    expect(canEditMaintenanceTask(adminCtx, cancelledTask)).toBe(false);
    expect(canDeleteMaintenanceTask(adminCtx, cancelledTask)).toBe(true);

    const suspendedTask = makeTask({
      organization: { id: 'cli-1', status: 'SUSPENDED' },
      status: 'SCHEDULED',
    });
    expect(canViewMaintenanceTask(adminCtx, suspendedTask)).toBe(true);
    expect(canEditMaintenanceTask(adminCtx, suspendedTask)).toBe(false);
    expect(canDeleteMaintenanceTask(adminCtx, suspendedTask)).toBe(false);
  });
});
