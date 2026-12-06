import { beforeEach, describe, expect, it } from 'vitest';
import type {
  OrganizationOption,
  SessionResponse,
  UserSummary,
} from '@/api/generated';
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

const baseUser: UserSummary = {
  id: 'user-1',
  email: 'admin@nexoit.local',
  fullName: 'Admin MSP',
  platformRole: null,
};

function makeAuthenticatedSession(
  org: OrganizationOption = mspOrg,
  token = 'jwt-token-1',
  user = baseUser,
): SessionResponse {
  return {
    accessToken: token,
    expiresIn: 900,
    tokenType: 'Bearer',
    requiresOrganizationSelection: false,
    user,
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

  it('incrementa sessionEpoch al cambiar user.platformRole con el mismo userId y organización', () => {
    useAuthStore.getState().setSession(makeAuthenticatedSession(mspOrg, 't1'));
    expect(useAuthStore.getState().sessionEpoch).toBe(1);

    useAuthStore.getState().setSession(
      makeAuthenticatedSession(mspOrg, 't2', {
        ...baseUser,
        platformRole: 'PLATFORM_ADMIN',
      }),
    );

    expect(useAuthStore.getState().sessionEpoch).toBe(2);
    expect(isCurrentSessionEpoch(1)).toBe(false);
    expect(isCurrentSessionEpoch(2)).toBe(true);
  });

  it('incrementa sessionEpoch al cambiar activeOrganization.role con el mismo userId y organizationId', () => {
    useAuthStore.getState().setSession(makeAuthenticatedSession(mspOrg, 't1'));
    expect(useAuthStore.getState().sessionEpoch).toBe(1);

    useAuthStore.getState().setSession(
      makeAuthenticatedSession(
        {
          ...mspOrg,
          role: 'MSP_TECHNICIAN',
        },
        't2',
      ),
    );

    expect(useAuthStore.getState().sessionEpoch).toBe(2);
    expect(isCurrentSessionEpoch(1)).toBe(false);
    expect(isCurrentSessionEpoch(2)).toBe(true);
  });

  it('no incrementa sessionEpoch en un refresh que solo renueva accessToken manteniendo iguales estado, usuario, roles y organización', () => {
    useAuthStore.getState().setSession(makeAuthenticatedSession(mspOrg, 't1'));
    expect(useAuthStore.getState().sessionEpoch).toBe(1);

    useAuthStore.getState().setSession(makeAuthenticatedSession(mspOrg, 't2'));
    expect(useAuthStore.getState().accessToken).toBe('t2');
    expect(useAuthStore.getState().sessionEpoch).toBe(1);
    expect(isCurrentSessionEpoch(1)).toBe(true);
  });

  it('incrementa sessionEpoch en clearSession y nunca lo reinicia ni reduce en secuencias de transiciones', () => {
    const epochs: number[] = [useAuthStore.getState().sessionEpoch];

    useAuthStore.getState().setBootstrappedUnauthenticated();
    epochs.push(useAuthStore.getState().sessionEpoch);

    useAuthStore.getState().setSession(makePendingSession());
    epochs.push(useAuthStore.getState().sessionEpoch);

    useAuthStore.getState().setSession(makeAuthenticatedSession(mspOrg, 't1'));
    epochs.push(useAuthStore.getState().sessionEpoch);

    useAuthStore
      .getState()
      .setSession(makeAuthenticatedSession(clientOrg, 't2'));
    epochs.push(useAuthStore.getState().sessionEpoch);

    useAuthStore.getState().bumpSessionEpoch();
    epochs.push(useAuthStore.getState().sessionEpoch);

    // clearSession no debe liberar prematuramente un bloqueo activo de transición
    useAuthStore.getState().setTransitioningContext(true);
    useAuthStore.getState().clearSession();
    epochs.push(useAuthStore.getState().sessionEpoch);

    const cleared = useAuthStore.getState();
    expect(cleared.status).toBe('unauthenticated');
    expect(cleared.accessToken).toBeNull();
    expect(cleared.user).toBeNull();
    expect(cleared.activeOrganization).toBeNull();
    expect(cleared.organizations).toEqual([]);
    expect(cleared.isTransitioningContext).toBe(true);

    for (let i = 1; i < epochs.length; i += 1) {
      expect(epochs[i]!).toBeGreaterThan(epochs[i - 1]!);
    }
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
