import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateOrganizationRequest,
  OrganizationResponse,
  UpdateOrganizationRequest,
} from '@/api/generated';
import { authApi } from '@/features/auth/api/auth-api';
import {
  deriveScopeKey,
  getCurrentScopeKey,
  queryKeys,
} from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth.store';
import {
  organizationsApi,
  type ListOrganizationsParams,
} from '../api/organizations-api';

function useOrganizationsQueryContext() {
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

async function syncMspAdminOrganizationsState(
  updatedOrganization?: OrganizationResponse,
): Promise<void> {
  const authState = useAuthStore.getState();
  const isMspAdmin =
    authState.user?.platformRole !== 'PLATFORM_ADMIN' &&
    authState.activeOrganization?.role === 'MSP_ADMIN';

  if (!isMspAdmin) {
    return;
  }

  if (
    updatedOrganization &&
    authState.activeOrganization?.id === updatedOrganization.id
  ) {
    useAuthStore.setState((state) => ({
      activeOrganization:
        state.activeOrganization &&
        state.activeOrganization.id === updatedOrganization.id
          ? {
              ...state.activeOrganization,
              name: updatedOrganization.name,
              slug: updatedOrganization.slug,
            }
          : state.activeOrganization,
    }));
  }

  try {
    const refreshed = await authApi.getOrganizations();
    useAuthStore.setState({ organizations: refreshed.organizations });
  } catch {
    // Fallo secundario no bloqueante: conserva el estado local si falla el refresco del selector.
  }
}

export function useOrganizationsList(params: ListOrganizationsParams) {
  const { scopeKey, isEnabled } = useOrganizationsQueryContext();

  const normalizedParams: Record<string, unknown> = {
    page: params.page,
    limit: params.limit,
    ...(params.status ? { status: params.status } : {}),
    ...(params.search?.trim() ? { search: params.search.trim() } : {}),
  };

  return useQuery({
    queryKey: queryKeys.organizations.list(scopeKey, normalizedParams),
    queryFn: ({ signal }) => organizationsApi.listOrganizations(params, signal),
    enabled: isEnabled,
  });
}

export function useOrganizationDetail(id: string | null) {
  const { scopeKey, isEnabled } = useOrganizationsQueryContext();

  return useQuery({
    queryKey: queryKeys.organizations.detail(scopeKey, id ?? ''),
    queryFn: ({ signal }) => {
      if (!id) {
        return Promise.reject(
          new Error('Identificador de organización requerido'),
        );
      }
      return organizationsApi.getOrganization(id, signal);
    },
    enabled: isEnabled && Boolean(id),
  });
}

export function useCreateOrganization() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateOrganizationRequest) =>
      organizationsApi.createOrganization(payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.organizations.all(getCurrentScopeKey()),
      });
      await syncMspAdminOrganizationsState();
    },
  });
}

export interface UpdateOrganizationVariables {
  id: string;
  payload: UpdateOrganizationRequest;
}

export function useUpdateOrganization() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, payload }: UpdateOrganizationVariables) =>
      organizationsApi.updateOrganization(id, payload),
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.organizations.all(getCurrentScopeKey()),
      });
      await syncMspAdminOrganizationsState(updated);
    },
  });
}

export function useSuspendOrganization() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => organizationsApi.suspendOrganization(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.organizations.all(getCurrentScopeKey()),
      });
      await syncMspAdminOrganizationsState();
    },
  });
}

export function useReactivateOrganization() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => organizationsApi.reactivateOrganization(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.organizations.all(getCurrentScopeKey()),
      });
      await syncMspAdminOrganizationsState();
    },
  });
}

export function useDeleteOrganization() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => organizationsApi.deleteOrganization(id),
    onSuccess: async (_data, deletedId) => {
      const scopeKey = getCurrentScopeKey();
      queryClient.removeQueries({
        queryKey: queryKeys.organizations.detail(scopeKey, deletedId),
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.organizations.all(scopeKey),
      });
      await syncMspAdminOrganizationsState();
    },
  });
}
