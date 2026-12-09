import { apiClient } from '@/api/client';
import type {
  AssetListResponse,
  AssetResponse,
  CreateAssetRequest,
  ListAssetsQuery,
  UpdateAssetRequest,
} from '@/api/generated';
import type { AssetCategory, AssetStatus } from '@/api/generated';

export const ASSETS_PAGE_SIZE = 20;
export const MAX_SEARCH_LENGTH = 100;

export type AssignmentFilter = 'ALL' | 'ASSIGNED' | 'UNASSIGNED';

export interface ListAssetsParams {
  organizationId: string;
  page: number;
  limit: number;
  category?: AssetCategory;
  status?: AssetStatus;
  unassigned?: boolean;
  search?: string;
}

export type CreateAssetPayload = CreateAssetRequest;
export type UpdateAssetPayload = UpdateAssetRequest;

function buildListQuery(params: ListAssetsParams): ListAssetsQuery {
  const page =
    Number.isInteger(params.page) && params.page >= 1 ? params.page : 1;
  const limit = params.limit;

  const query: ListAssetsQuery = {
    organizationId: params.organizationId,
    page,
    limit,
  };

  if (params.category) {
    query.category = params.category;
  }

  if (params.status) {
    query.status = params.status;
  }

  if (typeof params.unassigned === 'boolean') {
    query.unassigned = params.unassigned;
  }

  const trimmedSearch = params.search?.trim();
  if (trimmedSearch) {
    query.search = trimmedSearch.slice(0, MAX_SEARCH_LENGTH);
  }

  return query;
}

export const assetsApi = {
  async listAssets(
    params: ListAssetsParams,
    signal?: AbortSignal,
  ): Promise<AssetListResponse> {
    const response = await apiClient.get<AssetListResponse>('/assets', {
      params: buildListQuery(params),
      signal,
    });
    return response.data;
  },

  async getAsset(id: string, signal?: AbortSignal): Promise<AssetResponse> {
    const response = await apiClient.get<AssetResponse>(`/assets/${id}`, {
      signal,
    });
    return response.data;
  },

  async createAsset(payload: CreateAssetPayload): Promise<AssetResponse> {
    const response = await apiClient.post<AssetResponse>('/assets', payload);
    return response.data;
  },

  async updateAsset(
    id: string,
    payload: UpdateAssetPayload,
  ): Promise<AssetResponse> {
    const response = await apiClient.patch<AssetResponse>(
      `/assets/${id}`,
      payload,
    );
    return response.data;
  },

  async deleteAsset(id: string): Promise<void> {
    await apiClient.delete(`/assets/${id}`);
  },
};
