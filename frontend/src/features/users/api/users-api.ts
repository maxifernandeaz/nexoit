import { apiClient } from '@/api/client';
import type {
  ListUsersQuery,
  MembershipRole,
  UserListResponse,
  UserMemberResponse,
} from '@/api/generated';

export const USERS_PAGE_SIZE = 20;
export const MAX_SEARCH_LENGTH = 100;

export type MembershipStatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

export interface ListUsersParams {
  organizationId: string;
  page: number;
  limit: number;
  role?: MembershipRole;
  isActive?: boolean;
  search?: string;
}

export interface UpdateMembershipPayload {
  organizationId: string;
  role?: MembershipRole;
  isActive?: boolean;
}

function buildListQuery(params: ListUsersParams): ListUsersQuery {
  const page =
    Number.isInteger(params.page) && params.page >= 1 ? params.page : 1;
  const query: ListUsersQuery = {
    organizationId: params.organizationId,
    page,
    limit: params.limit,
  };

  if (params.role) {
    query.role = params.role;
  }

  if (typeof params.isActive === 'boolean') {
    query.isActive = params.isActive;
  }

  const trimmedSearch = params.search?.trim();
  if (trimmedSearch) {
    query.search = trimmedSearch.slice(0, MAX_SEARCH_LENGTH);
  }

  return query;
}

export const usersApi = {
  async listUsers(
    params: ListUsersParams,
    signal?: AbortSignal,
  ): Promise<UserListResponse> {
    const response = await apiClient.get<UserListResponse>('/users', {
      params: buildListQuery(params),
      signal,
    });
    return response.data;
  },

  async getUserMember(
    id: string,
    organizationId: string,
    signal?: AbortSignal,
  ): Promise<UserMemberResponse> {
    const response = await apiClient.get<UserMemberResponse>(`/users/${id}`, {
      params: { organizationId },
      signal,
    });
    return response.data;
  },

  async updateUserMembership(
    id: string,
    payload: UpdateMembershipPayload,
  ): Promise<UserMemberResponse> {
    const response = await apiClient.patch<UserMemberResponse>(
      `/users/${id}/membership`,
      payload,
    );
    return response.data;
  },

  async deleteUser(id: string, organizationId: string): Promise<void> {
    await apiClient.delete(`/users/${id}`, { params: { organizationId } });
  },
};
