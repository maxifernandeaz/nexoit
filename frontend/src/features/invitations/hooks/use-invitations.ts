import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  deriveScopeKey,
  getCurrentScopeKey,
  queryKeys,
} from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth.store';
import {
  invitationsApi,
  type CreateInvitationPayload,
  type ListInvitationsParams,
} from '../api/invitations-api';

function useInvitationsQueryContext() {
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

export interface UseInvitationsListParams extends Omit<
  ListInvitationsParams,
  'organizationId'
> {
  organizationId: string | null;
}

export function useInvitationsList(params: UseInvitationsListParams) {
  const { scopeKey, isEnabled } = useInvitationsQueryContext();

  const normalizedParams: Record<string, unknown> = {
    organizationId: params.organizationId,
    page: params.page,
    limit: params.limit,
    ...(params.status ? { status: params.status } : {}),
  };

  return useQuery({
    queryKey: queryKeys.invitations.list(scopeKey, normalizedParams),
    queryFn: ({ signal }) => {
      if (!params.organizationId) {
        return Promise.reject(new Error('Organización objetivo requerida'));
      }
      return invitationsApi.listInvitations(
        { ...params, organizationId: params.organizationId },
        signal,
      );
    },
    enabled: isEnabled && Boolean(params.organizationId),
  });
}

export function useCreateInvitation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateInvitationPayload) =>
      invitationsApi.createInvitation(payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.invitations.all(getCurrentScopeKey()),
      });
    },
  });
}

export function useRevokeInvitation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => invitationsApi.revokeInvitation(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.invitations.all(getCurrentScopeKey()),
      });
    },
  });
}
