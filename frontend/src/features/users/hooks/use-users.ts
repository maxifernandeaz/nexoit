import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  deriveScopeKey,
  getCurrentScopeKey,
  queryKeys,
} from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth.store';
import {
  usersApi,
  type ListUsersParams,
  type UpdateMembershipPayload,
} from '../api/users-api';

function useUsersQueryContext() {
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

export interface UseUsersListParams extends Omit<
  ListUsersParams,
  'organizationId'
> {
  organizationId: string | null;
}

export function useUsersList(params: UseUsersListParams) {
  const { scopeKey, isEnabled } = useUsersQueryContext();

  const normalizedParams: Record<string, unknown> = {
    organizationId: params.organizationId,
    page: params.page,
    limit: params.limit,
    ...(params.role ? { role: params.role } : {}),
    ...(typeof params.isActive === 'boolean'
      ? { isActive: params.isActive }
      : {}),
    ...(params.search?.trim() ? { search: params.search.trim() } : {}),
  };

  return useQuery({
    queryKey: queryKeys.users.list(scopeKey, normalizedParams),
    queryFn: ({ signal }) => {
      if (!params.organizationId) {
        return Promise.reject(new Error('Organización objetivo requerida'));
      }
      return usersApi.listUsers(
        { ...params, organizationId: params.organizationId },
        signal,
      );
    },
    enabled: isEnabled && Boolean(params.organizationId),
  });
}

export function useUserMember(
  id: string | null,
  organizationId: string | null,
) {
  const { scopeKey, isEnabled } = useUsersQueryContext();

  return useQuery({
    queryKey: queryKeys.users.detail(scopeKey, id ?? '', organizationId ?? ''),
    queryFn: ({ signal }) => {
      if (!id || !organizationId) {
        return Promise.reject(
          new Error('Identificador y organización objetivo requeridos'),
        );
      }
      return usersApi.getUserMember(id, organizationId, signal);
    },
    enabled: isEnabled && Boolean(id) && Boolean(organizationId),
  });
}

export interface UpdateUserMembershipVariables {
  id: string;
  payload: UpdateMembershipPayload;
}

export function useUpdateUserMembership() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, payload }: UpdateUserMembershipVariables) =>
      usersApi.updateUserMembership(id, payload),
    onSuccess: async (updated, variables) => {
      const scopeKey = getCurrentScopeKey();
      queryClient.setQueryData(
        queryKeys.users.detail(
          scopeKey,
          variables.id,
          variables.payload.organizationId,
        ),
        updated,
      );
      await queryClient.invalidateQueries({
        queryKey: queryKeys.users.all(scopeKey),
      });
    },
  });
}

export interface DeleteUserVariables {
  id: string;
  organizationId: string;
}

export function useDeleteUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, organizationId }: DeleteUserVariables) =>
      usersApi.deleteUser(id, organizationId),
    onSuccess: async (_data, variables) => {
      const scopeKey = getCurrentScopeKey();
      queryClient.removeQueries({
        queryKey: queryKeys.users.detail(
          scopeKey,
          variables.id,
          variables.organizationId,
        ),
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.users.all(scopeKey),
      });
    },
  });
}
