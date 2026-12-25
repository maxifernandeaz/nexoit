import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MaintenanceTaskResponse } from '@/api/generated';
import { assetsApi } from '@/features/assets/api/assets-api';
import { usersApi } from '@/features/users/api/users-api';
import {
  deriveScopeKey,
  getCurrentScopeKey,
  queryKeys,
} from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth.store';
import {
  maintenanceApi,
  type CreateMaintenanceTaskPayload,
  type ListMaintenanceTasksParams,
  type UpdateMaintenanceTaskPayload,
} from '../api/maintenance-api';

export const MAINTENANCE_PICKER_PAGE_SIZE = 20;
export const MAINTENANCE_PICKER_SEARCH_MAX_LENGTH = 100;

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

export function useMaintenanceQueryContext() {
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

function normalizePickerSearch(search?: string): string | undefined {
  const trimmed = search?.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.slice(0, MAINTENANCE_PICKER_SEARCH_MAX_LENGTH);
}

export function useMaintenanceList(
  params: ListMaintenanceTasksParams,
  enabled = true,
) {
  const { scopeKey, isEnabled } = useMaintenanceQueryContext();

  const trimmedSearch = params.search?.trim();

  const normalizedParams: Record<string, unknown> = {
    page: params.page,
    limit: params.limit,
    ...(params.organizationId ? { organizationId: params.organizationId } : {}),
    ...(params.status ? { status: params.status } : {}),
    ...(params.priority ? { priority: params.priority } : {}),
    ...(params.frequency ? { frequency: params.frequency } : {}),
    ...(params.assignedToId ? { assignedToId: params.assignedToId } : {}),
    ...(typeof params.unassigned === 'boolean' && !params.assignedToId
      ? { unassigned: params.unassigned }
      : {}),
    ...(params.assetId ? { assetId: params.assetId } : {}),
    ...(typeof params.overdue === 'boolean' ? { overdue: params.overdue } : {}),
    ...(trimmedSearch ? { search: trimmedSearch } : {}),
  };

  return useQuery({
    queryKey: queryKeys.maintenance.list(scopeKey, normalizedParams),
    queryFn: ({ signal }) =>
      maintenanceApi.listMaintenanceTasks(params, signal),
    enabled: isEnabled && enabled,
  });
}

export function useMaintenanceDetail(id: string | null) {
  const { scopeKey, isEnabled } = useMaintenanceQueryContext();

  return useQuery({
    queryKey: queryKeys.maintenance.detail(scopeKey, id ?? ''),
    queryFn: ({ signal }) => {
      if (!id) {
        return Promise.reject(
          new Error('Identificador de la tarea de mantenimiento requerido'),
        );
      }
      return maintenanceApi.getMaintenanceTask(id, signal);
    },
    enabled: isEnabled && Boolean(id),
  });
}

export function useCreateMaintenanceTask() {
  const queryClient = useQueryClient();

  return useMutation<
    MaintenanceTaskResponse,
    Error,
    CreateMaintenanceTaskPayload,
    MutationScopeContext
  >({
    mutationFn: (payload) => maintenanceApi.createMaintenanceTask(payload),
    onMutate: captureMutationScope,
    onSuccess: async (_created, _payload, context) => {
      if (!isOriginScopeCurrent(context)) {
        return;
      }
      await queryClient.invalidateQueries({
        queryKey: queryKeys.maintenance.all(context.scopeKey),
      });
    },
  });
}

export interface UpdateMaintenanceTaskVariables {
  id: string;
  payload: UpdateMaintenanceTaskPayload;
}

export function useUpdateMaintenanceTask() {
  const queryClient = useQueryClient();

  return useMutation<
    MaintenanceTaskResponse,
    Error,
    UpdateMaintenanceTaskVariables,
    MutationScopeContext
  >({
    mutationFn: ({ id, payload }) =>
      maintenanceApi.updateMaintenanceTask(id, payload),
    onMutate: captureMutationScope,
    onSuccess: async (updated, variables, context) => {
      if (!isOriginScopeCurrent(context)) {
        return;
      }
      queryClient.setQueryData(
        queryKeys.maintenance.detail(context.scopeKey, variables.id),
        updated,
      );
      await queryClient.invalidateQueries({
        queryKey: queryKeys.maintenance.all(context.scopeKey),
      });
    },
  });
}

export function useDeleteMaintenanceTask() {
  const queryClient = useQueryClient();

  return useMutation<void, Error, string, MutationScopeContext>({
    mutationFn: (id) => maintenanceApi.deleteMaintenanceTask(id),
    onMutate: captureMutationScope,
    onSuccess: async (_data, id, context) => {
      if (!isOriginScopeCurrent(context)) {
        return;
      }
      queryClient.removeQueries({
        queryKey: queryKeys.maintenance.detail(context.scopeKey, id),
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.maintenance.all(context.scopeKey),
      });
    },
  });
}

export interface MaintenanceUserPickerQuery {
  organizationId: string | null;
  page: number;
  search?: string;
}

export function useMaintenanceUserOptions(
  query: MaintenanceUserPickerQuery,
  enabled = true,
) {
  const { scopeKey, isEnabled } = useMaintenanceQueryContext();
  const page = Number.isInteger(query.page) && query.page >= 1 ? query.page : 1;
  const search = normalizePickerSearch(query.search);

  const normalizedParams: Record<string, unknown> = {
    organizationId: query.organizationId,
    page,
    limit: MAINTENANCE_PICKER_PAGE_SIZE,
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
          limit: MAINTENANCE_PICKER_PAGE_SIZE,
          isActive: true,
          ...(search ? { search } : {}),
        },
        signal,
      );
    },
    enabled: isEnabled && enabled && Boolean(query.organizationId),
  });
}

export interface MaintenanceAssetPickerQuery {
  organizationId: string | null;
  page: number;
  search?: string;
}

export function useMaintenanceAssetOptions(
  query: MaintenanceAssetPickerQuery,
  enabled = true,
) {
  const { scopeKey, isEnabled } = useMaintenanceQueryContext();
  const page = Number.isInteger(query.page) && query.page >= 1 ? query.page : 1;
  const search = normalizePickerSearch(query.search);

  const normalizedParams: Record<string, unknown> = {
    organizationId: query.organizationId,
    page,
    limit: MAINTENANCE_PICKER_PAGE_SIZE,
    ...(search ? { search } : {}),
  };

  return useQuery({
    queryKey: queryKeys.assets.list(scopeKey, normalizedParams),
    queryFn: ({ signal }) => {
      if (!query.organizationId) {
        return Promise.reject(new Error('Organización objetivo requerida'));
      }
      return assetsApi.listAssets(
        {
          organizationId: query.organizationId,
          page,
          limit: MAINTENANCE_PICKER_PAGE_SIZE,
          ...(search ? { search } : {}),
        },
        signal,
      );
    },
    enabled: isEnabled && enabled && Boolean(query.organizationId),
  });
}
