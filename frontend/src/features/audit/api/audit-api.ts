import { apiClient } from '@/api/client';
import type {
  AuditLogListResponse,
  AuditLogResponse,
  ListAuditLogsQuery,
} from '@/api/generated';

export const AUDIT_PAGE_SIZE = 20;
export const MAX_AUDIT_DATE_RANGE_DAYS = 90;
export const MAX_AUDIT_DATE_RANGE_MS =
  MAX_AUDIT_DATE_RANGE_DAYS * 24 * 60 * 60 * 1000;

export const AUDIT_ACTION_REGEX = /^[a-z0-9._-]+$/i;
export const MAX_AUDIT_ACTION_LENGTH = 100;

export const AUDIT_ENTITY_TYPE_REGEX = /^[A-Za-z0-9_.-]+$/;
export const MAX_AUDIT_ENTITY_TYPE_LENGTH = 64;

export const AUDIT_ENTITY_ID_REGEX = /^[^\p{Cc}]+$/u;
export const MAX_AUDIT_ENTITY_ID_LENGTH = 128;

export interface ListAuditLogsParams {
  page: number;
  limit: number;
  organizationId?: string;
  actorUserId?: string;
  action?: string;
  entityType?: string;
  entityId?: string;
  from?: string;
  to?: string;
}

function normalizeOptionalFilter(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

function buildListAuditLogsQuery(
  params: ListAuditLogsParams,
): ListAuditLogsQuery {
  const page =
    Number.isInteger(params.page) && params.page >= 1 ? params.page : 1;
  const limit =
    Number.isInteger(params.limit) && params.limit >= 1 && params.limit <= 100
      ? params.limit
      : AUDIT_PAGE_SIZE;

  const query: ListAuditLogsQuery = {
    page,
    limit,
  };

  const organizationId = normalizeOptionalFilter(params.organizationId);
  if (organizationId) {
    query.organizationId = organizationId;
  }

  const actorUserId = normalizeOptionalFilter(params.actorUserId);
  if (actorUserId) {
    query.actorUserId = actorUserId;
  }

  const action = normalizeOptionalFilter(params.action);
  if (action) {
    query.action = action;
  }

  const entityType = normalizeOptionalFilter(params.entityType);
  if (entityType) {
    query.entityType = entityType;
  }

  const entityId = normalizeOptionalFilter(params.entityId);
  if (entityId) {
    query.entityId = entityId;
  }

  const from = normalizeOptionalFilter(params.from);
  if (from) {
    query.from = from;
  }

  const to = normalizeOptionalFilter(params.to);
  if (to) {
    query.to = to;
  }

  return query;
}

export const auditApi = {
  async listAuditLogs(
    params: ListAuditLogsParams,
    signal?: AbortSignal,
  ): Promise<AuditLogListResponse> {
    const response = await apiClient.get<AuditLogListResponse>('/audit-logs', {
      params: buildListAuditLogsQuery(params),
      signal,
    });
    return response.data;
  },

  async getAuditLog(
    id: string,
    signal?: AbortSignal,
  ): Promise<AuditLogResponse> {
    const response = await apiClient.get<AuditLogResponse>(
      `/audit-logs/${id}`,
      {
        signal,
      },
    );
    return response.data;
  },
};
