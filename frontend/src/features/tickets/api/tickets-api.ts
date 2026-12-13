import { apiClient } from '@/api/client';
import type {
  CreateTicketCommentRequest,
  CreateTicketRequest,
  ListTicketCommentsQuery,
  ListTicketsQuery,
  TicketCategory,
  TicketCommentListResponse,
  TicketCommentResponse,
  TicketListResponse,
  TicketPriority,
  TicketResponse,
  TicketStatus,
  UpdateTicketRequest,
} from '@/api/generated';

export const TICKETS_PAGE_SIZE = 20;
export const TICKET_COMMENTS_PAGE_SIZE = 20;
export const MAX_SEARCH_LENGTH = 100;

export type AssignmentFilter = 'ALL' | 'UNASSIGNED' | 'MINE';

export interface ListTicketsParams {
  organizationId?: string;
  page: number;
  limit: number;
  status?: TicketStatus;
  priority?: TicketPriority;
  category?: TicketCategory;
  assignedToId?: string;
  unassigned?: boolean;
  requesterId?: string;
  assetId?: string;
  search?: string;
}

export interface ListTicketCommentsParams {
  page: number;
  limit: number;
}

export type CreateTicketPayload = CreateTicketRequest;
export type UpdateTicketPayload = UpdateTicketRequest;
export type CreateTicketCommentPayload = CreateTicketCommentRequest;

function buildListTicketsQuery(params: ListTicketsParams): ListTicketsQuery {
  const page =
    Number.isInteger(params.page) && params.page >= 1 ? params.page : 1;

  const query: ListTicketsQuery = {
    page,
    limit: params.limit,
  };

  if (params.organizationId) {
    query.organizationId = params.organizationId;
  }

  if (params.status) {
    query.status = params.status;
  }

  if (params.priority) {
    query.priority = params.priority;
  }

  if (params.category) {
    query.category = params.category;
  }

  if (params.assignedToId) {
    query.assignedToId = params.assignedToId;
  } else if (typeof params.unassigned === 'boolean') {
    query.unassigned = params.unassigned;
  }

  if (params.requesterId) {
    query.requesterId = params.requesterId;
  }

  if (params.assetId) {
    query.assetId = params.assetId;
  }

  const trimmedSearch = params.search?.trim();
  if (trimmedSearch) {
    query.search = trimmedSearch.slice(0, MAX_SEARCH_LENGTH);
  }

  return query;
}

function buildListTicketCommentsQuery(
  params: ListTicketCommentsParams,
): ListTicketCommentsQuery {
  const page =
    Number.isInteger(params.page) && params.page >= 1 ? params.page : 1;

  return {
    page,
    limit: params.limit,
  };
}

export const ticketsApi = {
  async listTickets(
    params: ListTicketsParams,
    signal?: AbortSignal,
  ): Promise<TicketListResponse> {
    const response = await apiClient.get<TicketListResponse>('/tickets', {
      params: buildListTicketsQuery(params),
      signal,
    });
    return response.data;
  },

  async getTicket(id: string, signal?: AbortSignal): Promise<TicketResponse> {
    const response = await apiClient.get<TicketResponse>(`/tickets/${id}`, {
      signal,
    });
    return response.data;
  },

  async createTicket(payload: CreateTicketPayload): Promise<TicketResponse> {
    const response = await apiClient.post<TicketResponse>('/tickets', payload);
    return response.data;
  },

  async updateTicket(
    id: string,
    payload: UpdateTicketPayload,
  ): Promise<TicketResponse> {
    const response = await apiClient.patch<TicketResponse>(
      `/tickets/${id}`,
      payload,
    );
    return response.data;
  },

  async deleteTicket(id: string): Promise<void> {
    await apiClient.delete(`/tickets/${id}`);
  },

  async listTicketComments(
    id: string,
    params: ListTicketCommentsParams,
    signal?: AbortSignal,
  ): Promise<TicketCommentListResponse> {
    const response = await apiClient.get<TicketCommentListResponse>(
      `/tickets/${id}/comments`,
      {
        params: buildListTicketCommentsQuery(params),
        signal,
      },
    );
    return response.data;
  },

  async addTicketComment(
    id: string,
    payload: CreateTicketCommentPayload,
  ): Promise<TicketCommentResponse> {
    const response = await apiClient.post<TicketCommentResponse>(
      `/tickets/${id}/comments`,
      payload,
    );
    return response.data;
  },
};
