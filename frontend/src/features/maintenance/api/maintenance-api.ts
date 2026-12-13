import { apiClient } from '@/api/client';
import type {
  CreateMaintenanceTaskRequest,
  ListMaintenanceTasksQuery,
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceTaskListResponse,
  MaintenanceTaskResponse,
  UpdateMaintenanceTaskRequest,
} from '@/api/generated';

export const MAINTENANCE_PAGE_SIZE = 20;
export const MAX_SEARCH_LENGTH = 100;

export type MaintenanceAssignmentFilter = 'ALL' | 'UNASSIGNED' | 'MINE';
export type MaintenanceOverdueFilter = 'ALL' | 'OVERDUE' | 'ON_TIME';

export interface ListMaintenanceTasksParams {
  organizationId?: string;
  page: number;
  limit: number;
  status?: MaintenanceStatus;
  priority?: MaintenancePriority;
  frequency?: MaintenanceFrequency;
  assignedToId?: string;
  unassigned?: boolean;
  assetId?: string;
  overdue?: boolean;
  search?: string;
}

export type CreateMaintenanceTaskPayload = CreateMaintenanceTaskRequest;
export type UpdateMaintenanceTaskPayload = UpdateMaintenanceTaskRequest;

function buildListMaintenanceTasksQuery(
  params: ListMaintenanceTasksParams,
): ListMaintenanceTasksQuery {
  const page =
    Number.isInteger(params.page) && params.page >= 1 ? params.page : 1;

  const query: ListMaintenanceTasksQuery = {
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

  if (params.frequency) {
    query.frequency = params.frequency;
  }

  if (params.assignedToId) {
    query.assignedToId = params.assignedToId;
  } else if (typeof params.unassigned === 'boolean') {
    query.unassigned = params.unassigned;
  }

  if (params.assetId) {
    query.assetId = params.assetId;
  }

  if (typeof params.overdue === 'boolean') {
    query.overdue = params.overdue;
  }

  const trimmedSearch = params.search?.trim();
  if (trimmedSearch) {
    query.search = trimmedSearch.slice(0, MAX_SEARCH_LENGTH);
  }

  return query;
}

export const maintenanceApi = {
  async listMaintenanceTasks(
    params: ListMaintenanceTasksParams,
    signal?: AbortSignal,
  ): Promise<MaintenanceTaskListResponse> {
    const response = await apiClient.get<MaintenanceTaskListResponse>(
      '/maintenance',
      {
        params: buildListMaintenanceTasksQuery(params),
        signal,
      },
    );
    return response.data;
  },

  async getMaintenanceTask(
    id: string,
    signal?: AbortSignal,
  ): Promise<MaintenanceTaskResponse> {
    const response = await apiClient.get<MaintenanceTaskResponse>(
      `/maintenance/${id}`,
      { signal },
    );
    return response.data;
  },

  async createMaintenanceTask(
    payload: CreateMaintenanceTaskPayload,
  ): Promise<MaintenanceTaskResponse> {
    const response = await apiClient.post<MaintenanceTaskResponse>(
      '/maintenance',
      payload,
    );
    return response.data;
  },

  async updateMaintenanceTask(
    id: string,
    payload: UpdateMaintenanceTaskPayload,
  ): Promise<MaintenanceTaskResponse> {
    const response = await apiClient.patch<MaintenanceTaskResponse>(
      `/maintenance/${id}`,
      payload,
    );
    return response.data;
  },

  async deleteMaintenanceTask(id: string): Promise<void> {
    await apiClient.delete(`/maintenance/${id}`);
  },
};
