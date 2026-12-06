import { apiClient } from '@/api/client';
import type {
  CreateOrganizationRequest,
  ListOrganizationsQuery,
  OrganizationListResponse,
  OrganizationResponse,
  OrganizationStatus,
  UpdateOrganizationRequest,
} from '@/api/generated';

export const ORGANIZATIONS_PAGE_SIZE = 20;
export const MAX_SEARCH_LENGTH = 100;

export type OrganizationStatusFilter = 'ALL' | OrganizationStatus;

export interface ListOrganizationsParams {
  page: number;
  limit: number;
  status?: OrganizationStatus;
  search?: string;
}

function buildListQuery(
  params: ListOrganizationsParams,
): ListOrganizationsQuery {
  const page =
    Number.isInteger(params.page) && params.page >= 1 ? params.page : 1;
  const query: ListOrganizationsQuery = {
    page,
    limit: params.limit,
  };

  if (params.status) {
    query.status = params.status;
  }

  const trimmedSearch = params.search?.trim();
  if (trimmedSearch) {
    query.search = trimmedSearch.slice(0, MAX_SEARCH_LENGTH);
  }

  return query;
}

export const organizationsApi = {
  async listOrganizations(
    params: ListOrganizationsParams,
    signal?: AbortSignal,
  ): Promise<OrganizationListResponse> {
    const response = await apiClient.get<OrganizationListResponse>(
      '/organizations',
      {
        params: buildListQuery(params),
        signal,
      },
    );
    return response.data;
  },

  async getOrganization(
    id: string,
    signal?: AbortSignal,
  ): Promise<OrganizationResponse> {
    const response = await apiClient.get<OrganizationResponse>(
      `/organizations/${id}`,
      { signal },
    );
    return response.data;
  },

  async createOrganization(
    payload: CreateOrganizationRequest,
  ): Promise<OrganizationResponse> {
    const response = await apiClient.post<OrganizationResponse>(
      '/organizations',
      payload,
    );
    return response.data;
  },

  async updateOrganization(
    id: string,
    payload: UpdateOrganizationRequest,
  ): Promise<OrganizationResponse> {
    const response = await apiClient.patch<OrganizationResponse>(
      `/organizations/${id}`,
      payload,
    );
    return response.data;
  },

  async suspendOrganization(id: string): Promise<OrganizationResponse> {
    const response = await apiClient.post<OrganizationResponse>(
      `/organizations/${id}/suspend`,
    );
    return response.data;
  },

  async reactivateOrganization(id: string): Promise<OrganizationResponse> {
    const response = await apiClient.post<OrganizationResponse>(
      `/organizations/${id}/reactivate`,
    );
    return response.data;
  },

  async deleteOrganization(id: string): Promise<void> {
    await apiClient.delete(`/organizations/${id}`);
  },
};
