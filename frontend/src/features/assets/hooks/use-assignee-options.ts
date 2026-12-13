import { useQuery } from '@tanstack/react-query';
import type { AssetAssignedUserSummary } from '@/api/generated';
import { usersApi } from '@/features/users/api/users-api';
import { deriveScopeKey, queryKeys } from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth.store';

export const ASSIGNEE_OPTIONS_PAGE_SIZE = 20;
export const ASSIGNEE_SEARCH_MAX_LENGTH = 100;

export interface AssigneeOptionsQuery {
  organizationId: string | null;
  page: number;
  search?: string;
}

export function toAssigneeSummary(member: {
  id: string;
  email: string;
  fullName: string;
}): AssetAssignedUserSummary {
  return {
    id: member.id,
    email: member.email,
    fullName: member.fullName,
  };
}

function useAssigneeOptionsQueryContext() {
  const status = useAuthStore((state) => state.status);
  const isTransitioningContext = useAuthStore(
    (state) => state.isTransitioningContext,
  );
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const scopeKey = deriveScopeKey({ user, activeOrganization });
  const isEnabled = status === 'authenticated' && !isTransitioningContext;

  return { scopeKey, isEnabled };
}

function normalizeSearch(search?: string): string | undefined {
  const trimmed = search?.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.slice(0, ASSIGNEE_SEARCH_MAX_LENGTH);
}

export function useAssigneeOptions(
  query: AssigneeOptionsQuery,
  enabled = true,
) {
  const { scopeKey, isEnabled } = useAssigneeOptionsQueryContext();

  const page = Number.isInteger(query.page) && query.page >= 1 ? query.page : 1;
  const search = normalizeSearch(query.search);

  const normalizedParams: Record<string, unknown> = {
    organizationId: query.organizationId,
    page,
    limit: ASSIGNEE_OPTIONS_PAGE_SIZE,
    isActive: true,
    ...(search ? { search } : {}),
  };

  return useQuery({
    queryKey: queryKeys.users.list(scopeKey, normalizedParams),
    queryFn: ({ signal }) => {
      if (!query.organizationId) {
        return Promise.reject(new Error('Organización objetivo requerida'));
      }
      return usersApi.listUsers(
        {
          organizationId: query.organizationId,
          page,
          limit: ASSIGNEE_OPTIONS_PAGE_SIZE,
          isActive: true,
          ...(search ? { search } : {}),
        },
        signal,
      );
    },
    enabled: isEnabled && enabled && Boolean(query.organizationId),
  });
}
