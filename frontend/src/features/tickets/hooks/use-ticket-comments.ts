import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import type { TicketCommentResponse } from '@/api/generated';
import { getCurrentScopeKey, queryKeys } from '@/lib/query-keys';
import {
  TICKET_COMMENTS_PAGE_SIZE,
  ticketsApi,
  type CreateTicketCommentPayload,
} from '../api/tickets-api';
import { useTicketsQueryContext } from './use-tickets';

interface CommentMutationScopeContext {
  scopeKey: string;
  ticketId: string;
}

export function useTicketComments(ticketId: string | null) {
  const { scopeKey, isEnabled } = useTicketsQueryContext();

  return useInfiniteQuery({
    queryKey: queryKeys.tickets.comments(scopeKey, ticketId ?? '', {
      limit: TICKET_COMMENTS_PAGE_SIZE,
    }),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => {
      if (!ticketId) {
        return Promise.reject(new Error('Identificador del ticket requerido'));
      }
      return ticketsApi.listTicketComments(
        ticketId,
        { page: pageParam, limit: TICKET_COMMENTS_PAGE_SIZE },
        signal,
      );
    },
    getNextPageParam: (lastPage) =>
      lastPage.meta.page < lastPage.meta.totalPages
        ? lastPage.meta.page + 1
        : undefined,
    enabled: isEnabled && Boolean(ticketId),
  });
}

export interface AddTicketCommentVariables {
  ticketId: string;
  payload: CreateTicketCommentPayload;
}

export function useAddTicketComment() {
  const queryClient = useQueryClient();

  return useMutation<
    TicketCommentResponse,
    Error,
    AddTicketCommentVariables,
    CommentMutationScopeContext
  >({
    mutationFn: ({ ticketId, payload }) =>
      ticketsApi.addTicketComment(ticketId, payload),
    onMutate: ({ ticketId }) => ({
      scopeKey: getCurrentScopeKey(),
      ticketId,
    }),
    onSuccess: async (_created, variables, context) => {
      if (!context || context.scopeKey !== getCurrentScopeKey()) {
        return;
      }
      await queryClient.invalidateQueries({
        queryKey: queryKeys.tickets.comments(
          context.scopeKey,
          variables.ticketId,
        ),
      });
    },
  });
}
