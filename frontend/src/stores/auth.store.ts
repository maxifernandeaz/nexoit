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
  updateUserProfile: (
    profile: Pick<UserSummary, 'id' | 'email' | 'fullName' | 'platformRole'>,
  ) => void;
  syncProfileSession: (session: SessionResponse) => void;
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

  updateUserProfile: (profile) =>
    set((state) => {
      if (state.status !== 'authenticated' || state.user?.id !== profile.id) {
        return state;
      }

      return {
        user: {
          ...state.user,
          id: profile.id,
          email: profile.email,
          fullName: profile.fullName,
          platformRole: state.user.platformRole,
        },
      };
    }),

  syncProfileSession: (session) =>
    set((state) => {
      if (state.status !== 'authenticated' || state.user === null) {
        return state;
      }
      if (session.requiresOrganizationSelection) {
        return state;
      }
      if (
        session.user.id !== state.user.id ||
        session.user.platformRole !== state.user.platformRole
      ) {
        return state;
      }
      if (
        (session.activeOrganization?.id ?? null) !==
          (state.activeOrganization?.id ?? null) ||
        (session.activeOrganization?.role ?? null) !==
          (state.activeOrganization?.role ?? null)
      ) {
        return state;
      }

      return {
        user: session.user,
        organizations: session.organizations,
      };
    }),
}));

export function isCurrentSessionEpoch(epoch: number): boolean {
  return useAuthStore.getState().sessionEpoch === epoch;
}
