import { create } from 'zustand';
import type {
  OrganizationOption,
  SessionResponse,
  UserSummary,
} from '@/api/generated';

export type AuthStatus =
  'unknown' | 'unauthenticated' | 'pending_organization' | 'authenticated';

export interface AuthState {
  status: AuthStatus;
  sessionEpoch: number;
  accessToken: string | null;
  expiresIn: number | null;
  user: UserSummary | null;
  activeOrganization: OrganizationOption | null;
  organizations: OrganizationOption[];
  isTransitioningContext: boolean;
  setSession: (session: SessionResponse) => void;
  setBootstrappedUnauthenticated: () => void;
  setTransitioningContext: (value: boolean) => void;
  bumpSessionEpoch: () => number;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'unknown',
  sessionEpoch: 0,
  accessToken: null,
  expiresIn: null,
  user: null,
  activeOrganization: null,
  organizations: [],
  isTransitioningContext: false,

  setSession: (session) =>
    set((state) => {
      const isPendingSelection =
        session.requiresOrganizationSelection || session.accessToken === null;

      const nextStatus: AuthStatus = isPendingSelection
        ? 'pending_organization'
        : 'authenticated';
      const nextAccessToken = isPendingSelection ? null : session.accessToken;
      const nextExpiresIn = isPendingSelection ? null : session.expiresIn;
      const nextActiveOrg = isPendingSelection
        ? null
        : session.activeOrganization;

      const contextChanged =
        state.status !== nextStatus ||
        state.user?.id !== session.user.id ||
        state.user?.platformRole !== session.user.platformRole ||
        state.activeOrganization?.id !== nextActiveOrg?.id ||
        state.activeOrganization?.role !== nextActiveOrg?.role;

      return {
        status: nextStatus,
        sessionEpoch: contextChanged
          ? state.sessionEpoch + 1
          : state.sessionEpoch,
        accessToken: nextAccessToken,
        expiresIn: nextExpiresIn,
        user: session.user,
        activeOrganization: nextActiveOrg,
        organizations: session.organizations,
      };
    }),

  setBootstrappedUnauthenticated: () =>
    set((state) => ({
      status: 'unauthenticated',
      sessionEpoch: state.sessionEpoch + 1,
      accessToken: null,
      expiresIn: null,
      user: null,
      activeOrganization: null,
      organizations: [],
    })),

  setTransitioningContext: (value) =>
    set({
      isTransitioningContext: value,
    }),

  bumpSessionEpoch: () => {
    const nextEpoch = get().sessionEpoch + 1;
    set({ sessionEpoch: nextEpoch });
    return nextEpoch;
  },

  clearSession: () =>
    set((state) => ({
      status: 'unauthenticated',
      sessionEpoch: state.sessionEpoch + 1,
      accessToken: null,
      expiresIn: null,
      user: null,
      activeOrganization: null,
      organizations: [],
    })),
}));

export function isCurrentSessionEpoch(epoch: number): boolean {
  return useAuthStore.getState().sessionEpoch === epoch;
}
