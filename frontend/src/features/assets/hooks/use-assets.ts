import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AssetResponse } from '@/api/generated';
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

interface MutationScopeContext {
  scopeKey: string;
}

function captureMutationScope(): MutationScopeContext {
  return { scopeKey: getCurrentScopeKey() };
}

function isOriginScopeCurrent(
  context: MutationScopeContext | undefined,
): context is MutationScopeContext {
  return context !== undefined && context.scopeKey === getCurrentScopeKey();
}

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

  return useMutation<
    AssetResponse,
    Error,
    CreateAssetPayload,
    MutationScopeContext
  >({
    mutationFn: (payload) => assetsApi.createAsset(payload),
    onMutate: captureMutationScope,
    onSuccess: async (_created, _payload, context) => {
      if (!isOriginScopeCurrent(context)) {
        return;
      }
      await queryClient.invalidateQueries({
        queryKey: queryKeys.assets.all(context.scopeKey),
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

  return useMutation<
    AssetResponse,
    Error,
    UpdateAssetVariables,
    MutationScopeContext
  >({
    mutationFn: ({ id, payload }) => assetsApi.updateAsset(id, payload),
    onMutate: captureMutationScope,
    onSuccess: async (updated, variables, context) => {
      if (!isOriginScopeCurrent(context)) {
        return;
      }
      queryClient.setQueryData(
        queryKeys.assets.detail(context.scopeKey, variables.id),
        updated,
      );
      await queryClient.invalidateQueries({
        queryKey: queryKeys.assets.all(context.scopeKey),
      });
    },
  });
}

export function useDeleteAsset() {
  const queryClient = useQueryClient();

  return useMutation<void, Error, string, MutationScopeContext>({
    mutationFn: (id) => assetsApi.deleteAsset(id),
    onMutate: captureMutationScope,
    onSuccess: async (_data, id, context) => {
      if (!isOriginScopeCurrent(context)) {
        return;
      }
      queryClient.removeQueries({
        queryKey: queryKeys.assets.detail(context.scopeKey, id),
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.assets.all(context.scopeKey),
      });
    },
  });
}
