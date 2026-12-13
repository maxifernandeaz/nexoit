import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TicketResponse } from '@/api/generated';
import { assetsApi } from '@/features/assets/api/assets-api';
import { usersApi } from '@/features/users/api/users-api';
import {
  deriveScopeKey,
  getCurrentScopeKey,
  queryKeys,
} from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth.store';
import {
  ticketsApi,
  type CreateTicketPayload,
  type ListTicketsParams,
  type UpdateTicketPayload,
} from '../api/tickets-api';

export const TICKET_PICKER_PAGE_SIZE = 20;
export const TICKET_PICKER_SEARCH_MAX_LENGTH = 100;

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

export function useTicketsQueryContext() {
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
  return trimmed.slice(0, TICKET_PICKER_SEARCH_MAX_LENGTH);
}

export function useTicketsList(params: ListTicketsParams, enabled = true) {
  const { scopeKey, isEnabled } = useTicketsQueryContext();

  const trimmedSearch = params.search?.trim();

  const normalizedParams: Record<string, unknown> = {
    page: params.page,
    limit: params.limit,
    ...(params.organizationId ? { organizationId: params.organizationId } : {}),
    ...(params.status ? { status: params.status } : {}),
    ...(params.priority ? { priority: params.priority } : {}),
    ...(params.category ? { category: params.category } : {}),
    ...(params.assignedToId ? { assignedToId: params.assignedToId } : {}),
    ...(typeof params.unassigned === 'boolean' && !params.assignedToId
      ? { unassigned: params.unassigned }
      : {}),
    ...(params.requesterId ? { requesterId: params.requesterId } : {}),
    ...(params.assetId ? { assetId: params.assetId } : {}),
    ...(trimmedSearch ? { search: trimmedSearch } : {}),
  };

  return useQuery({
    queryKey: queryKeys.tickets.list(scopeKey, normalizedParams),
    queryFn: ({ signal }) => ticketsApi.listTickets(params, signal),
    enabled: isEnabled && enabled,
  });
}

export function useTicketDetail(id: string | null) {
  const { scopeKey, isEnabled } = useTicketsQueryContext();

  return useQuery({
    queryKey: queryKeys.tickets.detail(scopeKey, id ?? ''),
    queryFn: ({ signal }) => {
      if (!id) {
        return Promise.reject(new Error('Identificador del ticket requerido'));
      }
      return ticketsApi.getTicket(id, signal);
    },
    enabled: isEnabled && Boolean(id),
  });
}

export function useCreateTicket() {
  const queryClient = useQueryClient();

  return useMutation<
    TicketResponse,
    Error,
    CreateTicketPayload,
    MutationScopeContext
  >({
    mutationFn: (payload) => ticketsApi.createTicket(payload),
    onMutate: captureMutationScope,
    onSuccess: async (_created, _payload, context) => {
      if (!isOriginScopeCurrent(context)) {
        return;
      }
      await queryClient.invalidateQueries({
        queryKey: queryKeys.tickets.all(context.scopeKey),
      });
    },
  });
}

export interface UpdateTicketVariables {
  id: string;
  payload: UpdateTicketPayload;
}

export function useUpdateTicket() {
  const queryClient = useQueryClient();

  return useMutation<
    TicketResponse,
    Error,
    UpdateTicketVariables,
    MutationScopeContext
  >({
    mutationFn: ({ id, payload }) => ticketsApi.updateTicket(id, payload),
    onMutate: captureMutationScope,
    onSuccess: async (updated, variables, context) => {
      if (!isOriginScopeCurrent(context)) {
        return;
      }
      queryClient.setQueryData(
        queryKeys.tickets.detail(context.scopeKey, variables.id),
        updated,
      );
      await queryClient.invalidateQueries({
        queryKey: queryKeys.tickets.all(context.scopeKey),
      });
    },
  });
}

export function useDeleteTicket() {
  const queryClient = useQueryClient();

  return useMutation<void, Error, string, MutationScopeContext>({
    mutationFn: (id) => ticketsApi.deleteTicket(id),
    onMutate: captureMutationScope,
    onSuccess: async (_data, id, context) => {
      if (!isOriginScopeCurrent(context)) {
        return;
      }
      queryClient.removeQueries({
        queryKey: queryKeys.tickets.detail(context.scopeKey, id),
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.tickets.all(context.scopeKey),
      });
    },
  });
}

export interface TicketUserPickerQuery {
  organizationId: string | null;
  page: number;
  search?: string;
}

export function useTicketUserOptions(
  query: TicketUserPickerQuery,
  enabled = true,
) {
  const { scopeKey, isEnabled } = useTicketsQueryContext();
  const page = Number.isInteger(query.page) && query.page >= 1 ? query.page : 1;
  const search = normalizePickerSearch(query.search);

  const normalizedParams: Record<string, unknown> = {
    organizationId: query.organizationId,
    page,
    limit: TICKET_PICKER_PAGE_SIZE,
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
          limit: TICKET_PICKER_PAGE_SIZE,
          isActive: true,
          ...(search ? { search } : {}),
        },
        signal,
      );
    },
    enabled: isEnabled && enabled && Boolean(query.organizationId),
  });
}

export interface TicketAssetPickerQuery {
  organizationId: string | null;
  page: number;
  search?: string;
}

export function useTicketAssetOptions(
  query: TicketAssetPickerQuery,
  enabled = true,
) {
  const { scopeKey, isEnabled } = useTicketsQueryContext();
  const page = Number.isInteger(query.page) && query.page >= 1 ? query.page : 1;
  const search = normalizePickerSearch(query.search);

  const normalizedParams: Record<string, unknown> = {
    organizationId: query.organizationId,
    page,
    limit: TICKET_PICKER_PAGE_SIZE,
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
          limit: TICKET_PICKER_PAGE_SIZE,
          ...(search ? { search } : {}),
        },
        signal,
      );
    },
    enabled: isEnabled && enabled && Boolean(query.organizationId),
  });
}
