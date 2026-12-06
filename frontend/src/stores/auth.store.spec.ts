import { beforeEach, describe, expect, it } from 'vitest';
import type { OrganizationOption, SessionResponse } from '@/api/generated';
import { isCurrentSessionEpoch, useAuthStore } from './auth.store';

const mspOrg: OrganizationOption = {
  id: 'org-msp-1',
  name: 'NexoIT MSP',
  slug: 'nexoit-msp',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const clientOrg: OrganizationOption = {
  id: 'org-client-1',
  name: 'Acme Corp',
  slug: 'acme-corp',
  type: 'CLIENT',
  mspId: 'org-msp-1',
  role: 'MSP_ADMIN',
};

const baseUser = {
  id: 'user-1',
  email: 'admin@nexoit.local',
  fullName: 'Admin MSP',
  platformRole: null,
};

function makeAuthenticatedSession(
  org: OrganizationOption = mspOrg,
  token = 'jwt-token-1',
): SessionResponse {
  return {
    accessToken: token,
    expiresIn: 900,
    tokenType: 'Bearer',
    requiresOrganizationSelection: false,
    user: baseUser,
    activeOrganization: org,
    organizations: [mspOrg, clientOrg],
  };
}

function makePendingSession(): SessionResponse {
  return {
    accessToken: null,
    expiresIn: null,
    tokenType: null,
    requiresOrganizationSelection: true,
    user: baseUser,
    activeOrganization: null,
    organizations: [mspOrg, clientOrg],
  };
}

describe('useAuthStore', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    useAuthStore.setState({
      status: 'unknown',
      sessionEpoch: 0,
      accessToken: null,
      expiresIn: null,
      user: null,
      activeOrganization: null,
      organizations: [],
      isTransitioningContext: false,
    });
  });

  it('inicia en estado unknown con sessionEpoch 0 y sin persistencia', () => {
    const state = useAuthStore.getState();

    expect(state.status).toBe('unknown');
    expect(state.sessionEpoch).toBe(0);
    expect(state.accessToken).toBeNull();
    expect(state.isTransitioningContext).toBe(false);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('transiciona a pending_organization cuando accessToken es null o requiresOrganizationSelection es true', () => {
    useAuthStore.getState().setSession(makePendingSession());
    const state = useAuthStore.getState();

    expect(state.status).toBe('pending_organization');
    expect(state.accessToken).toBeNull();
    expect(state.activeOrganization).toBeNull();
    expect(state.organizations).toHaveLength(2);
    expect(state.sessionEpoch).toBe(1);
    expect(isCurrentSessionEpoch(1)).toBe(true);
  });

  it('transiciona a authenticated e incrementa sessionEpoch cuando cambia la sesión o la organización activa', () => {
    useAuthStore.getState().setSession(makeAuthenticatedSession(mspOrg, 't1'));
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(useAuthStore.getState().sessionEpoch).toBe(1);

    // Refresh silencioso en la misma organización y usuario: mantiene sessionEpoch
    useAuthStore.getState().setSession(makeAuthenticatedSession(mspOrg, 't2'));
    expect(useAuthStore.getState().accessToken).toBe('t2');
    expect(useAuthStore.getState().sessionEpoch).toBe(1);

    // Cambio de organización activa: incrementa sessionEpoch
    useAuthStore
      .getState()
      .setSession(makeAuthenticatedSession(clientOrg, 't3'));
    expect(useAuthStore.getState().activeOrganization?.id).toBe('org-client-1');
    expect(useAuthStore.getState().sessionEpoch).toBe(2);
    expect(isCurrentSessionEpoch(1)).toBe(false);
    expect(isCurrentSessionEpoch(2)).toBe(true);
  });

  it('incrementa sessionEpoch en setBootstrappedUnauthenticated, bumpSessionEpoch y clearSession', () => {
    useAuthStore.getState().setBootstrappedUnauthenticated();
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useAuthStore.getState().sessionEpoch).toBe(1);

    const bumped = useAuthStore.getState().bumpSessionEpoch();
    expect(bumped).toBe(2);
    expect(isCurrentSessionEpoch(2)).toBe(true);

    useAuthStore.getState().setTransitioningContext(true);
    useAuthStore.getState().clearSession();

    const cleared = useAuthStore.getState();
    expect(cleared.status).toBe('unauthenticated');
    expect(cleared.accessToken).toBeNull();
    expect(cleared.user).toBeNull();
    expect(cleared.activeOrganization).toBeNull();
    expect(cleared.organizations).toEqual([]);
    expect(cleared.isTransitioningContext).toBe(false);
    expect(cleared.sessionEpoch).toBe(3);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
