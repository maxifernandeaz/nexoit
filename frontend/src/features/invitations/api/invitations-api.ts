import { apiClient } from '@/api/client';
import type {
  CreateInvitationResponse,
  InvitationListResponse,
  InvitationResponse,
  InvitationStatus,
  ListInvitationsQuery,
  MembershipRole,
} from '@/api/generated';

export const INVITATIONS_PAGE_SIZE = 20;

export type InvitationStatusFilter = 'ALL' | InvitationStatus;

export interface ListInvitationsParams {
  organizationId: string;
  page: number;
  limit: number;
  status?: InvitationStatus;
}

export interface CreateInvitationPayload {
  organizationId: string;
  email: string;
  role: MembershipRole;
}

function buildListQuery(params: ListInvitationsParams): ListInvitationsQuery {
  const page =
    Number.isInteger(params.page) && params.page >= 1 ? params.page : 1;
  const query: ListInvitationsQuery = {
    organizationId: params.organizationId,
    page,
    limit: params.limit,
  };

  if (params.status) {
    query.status = params.status;
  }

  return query;
}

export const invitationsApi = {
  async listInvitations(
    params: ListInvitationsParams,
    signal?: AbortSignal,
  ): Promise<InvitationListResponse> {
    const response = await apiClient.get<InvitationListResponse>(
      '/invitations',
      {
        params: buildListQuery(params),
        signal,
      },
    );
    return response.data;
  },

  async createInvitation(
    payload: CreateInvitationPayload,
  ): Promise<CreateInvitationResponse> {
    const response = await apiClient.post<CreateInvitationResponse>(
      '/invitations',
      {
        organizationId: payload.organizationId,
        email: payload.email.trim().toLowerCase(),
        role: payload.role,
      },
    );
    return response.data;
  },

  async revokeInvitation(id: string): Promise<InvitationResponse> {
    const response = await apiClient.delete<InvitationResponse>(
      `/invitations/${id}`,
    );
    return response.data;
  },
};
