import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  deriveScopeKey,
  getCurrentScopeKey,
  queryKeys,
} from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth.store';
import {
  assetsApi,
  type CreateAssetPayload,
  type ListAssetsParams,
  type UpdateAssetPayload,
} from '../api/assets-api';

function useAssetsQueryContext() {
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

export interface UseAssetsListParams extends Omit<
  ListAssetsParams,
  'organizationId'
> {
  organizationId: string | null;
}

export function useAssetsList(params: UseAssetsListParams) {
  const { scopeKey, isEnabled } = useAssetsQueryContext();

  const trimmedSearch = params.search?.trim();

  const normalizedParams: Record<string, unknown> = {
    organizationId: params.organizationId,
    page: params.page,
    limit: params.limit,
    ...(params.category ? { category: params.category } : {}),
    ...(params.status ? { status: params.status } : {}),
    ...(typeof params.unassigned === 'boolean'
      ? { unassigned: params.unassigned }
      : {}),
    ...(trimmedSearch ? { search: trimmedSearch } : {}),
  };

  return useQuery({
    queryKey: queryKeys.assets.list(scopeKey, normalizedParams),
    queryFn: ({ signal }) => {
      if (!params.organizationId) {
        return Promise.reject(new Error('Organización objetivo requerida'));
      }
      return assetsApi.listAssets(
        { ...params, organizationId: params.organizationId },
        signal,
      );
    },
    enabled: isEnabled && Boolean(params.organizationId),
  });
}

export function useAssetDetail(id: string | null) {
  const { scopeKey, isEnabled } = useAssetsQueryContext();

  return useQuery({
    queryKey: queryKeys.assets.detail(scopeKey, id ?? ''),
    queryFn: ({ signal }) => {
      if (!id) {
        return Promise.reject(new Error('Identificador del activo requerido'));
      }
      return assetsApi.getAsset(id, signal);
    },
    enabled: isEnabled && Boolean(id),
  });
}

export function useCreateAsset() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateAssetPayload) => assetsApi.createAsset(payload),
    onSuccess: async () => {
      const scopeKey = getCurrentScopeKey();
      await queryClient.invalidateQueries({
        queryKey: queryKeys.assets.all(scopeKey),
      });
    },
  });
}

export interface UpdateAssetVariables {
  id: string;
  payload: UpdateAssetPayload;
}

export function useUpdateAsset() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, payload }: UpdateAssetVariables) =>
      assetsApi.updateAsset(id, payload),
    onSuccess: async (updated, variables) => {
      const scopeKey = getCurrentScopeKey();
      queryClient.setQueryData(
        queryKeys.assets.detail(scopeKey, variables.id),
        updated,
      );
      await queryClient.invalidateQueries({
        queryKey: queryKeys.assets.all(scopeKey),
      });
    },
  });
}

export function useDeleteAsset() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => assetsApi.deleteAsset(id),
    onSuccess: async (_data, id) => {
      const scopeKey = getCurrentScopeKey();
      queryClient.removeQueries({
        queryKey: queryKeys.assets.detail(scopeKey, id),
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.assets.all(scopeKey),
      });
    },
  });
}
