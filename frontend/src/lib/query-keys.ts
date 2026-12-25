import { useAuthStore, type AuthState } from '@/stores/auth.store';

export function deriveScopeKey(
  state: Pick<AuthState, 'activeOrganization' | 'user'>,
): string {
  if (!state.user) {
    return 'anonymous';
  }

  const effectiveRole =
    state.activeOrganization?.role ?? state.user.platformRole ?? 'none';
  const tenantScope =
    state.activeOrganization?.id ??
    (state.user.platformRole ? 'platform' : 'anonymous');

  return `${state.user.id}:${effectiveRole}:${tenantScope}`;
}

export function getCurrentScopeKey(): string {
  return deriveScopeKey(useAuthStore.getState());
}

export const queryKeys = {
  auth: {
    all: ['auth'] as const,
    me: (scopeKey: string) => ['auth', 'me', scopeKey] as const,
    organizations: (scopeKey: string) =>
      ['auth', 'organizations', scopeKey] as const,
  },
  dashboard: {
    all: (scopeKey: string) => ['dashboard', scopeKey] as const,
    summary: (scopeKey: string, organizationId?: string) =>
      ['dashboard', scopeKey, 'summary', organizationId ?? 'all'] as const,
  },
  organizations: {
    all: (scopeKey: string) => ['organizations', scopeKey] as const,
    list: (scopeKey: string, params?: Record<string, unknown>) =>
      ['organizations', scopeKey, 'list', params ?? {}] as const,
    detail: (scopeKey: string, id: string) =>
      ['organizations', scopeKey, 'detail', id] as const,
  },
  users: {
    all: (scopeKey: string) => ['users', scopeKey] as const,
    list: (scopeKey: string, params?: Record<string, unknown>) =>
      ['users', scopeKey, 'list', params ?? {}] as const,
    detail: (scopeKey: string, id: string, organizationId: string) =>
      ['users', scopeKey, 'detail', id, organizationId] as const,
  },
  invitations: {
    all: (scopeKey: string) => ['invitations', scopeKey] as const,
    list: (scopeKey: string, params?: Record<string, unknown>) =>
      ['invitations', scopeKey, 'list', params ?? {}] as const,
  },
  assets: {
    all: (scopeKey: string) => ['assets', scopeKey] as const,
    list: (scopeKey: string, params?: Record<string, unknown>) =>
      ['assets', scopeKey, 'list', params ?? {}] as const,
    detail: (scopeKey: string, id: string) =>
      ['assets', scopeKey, 'detail', id] as const,
  },
  tickets: {
    all: (scopeKey: string) => ['tickets', scopeKey] as const,
    list: (scopeKey: string, params?: Record<string, unknown>) =>
      ['tickets', scopeKey, 'list', params ?? {}] as const,
    detail: (scopeKey: string, id: string) =>
      ['tickets', scopeKey, 'detail', id] as const,
    comments: (
      scopeKey: string,
      id: string,
      params?: Record<string, unknown>,
    ) => ['tickets', scopeKey, 'detail', id, 'comments', params ?? {}] as const,
  },
  maintenance: {
    all: (scopeKey: string) => ['maintenance', scopeKey] as const,
    list: (scopeKey: string, params?: Record<string, unknown>) =>
      ['maintenance', scopeKey, 'list', params ?? {}] as const,
    detail: (scopeKey: string, id: string) =>
      ['maintenance', scopeKey, 'detail', id] as const,
  },
  auditLogs: {
    all: (scopeKey: string) => ['auditLogs', scopeKey] as const,
    list: (scopeKey: string, params?: Record<string, unknown>) =>
      ['auditLogs', scopeKey, 'list', params ?? {}] as const,
    detail: (scopeKey: string, id: string) =>
      ['auditLogs', scopeKey, 'detail', id] as const,
  },
  profile: {
    detail: (scopeKey: string) => ['profile', scopeKey] as const,
  },
};
