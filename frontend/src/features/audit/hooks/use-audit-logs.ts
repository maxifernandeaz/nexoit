import { useQuery } from '@tanstack/react-query';
import type { AuditLogListResponse, AuditLogResponse } from '@/api/generated';
import { deriveScopeKey, queryKeys } from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth.store';
import { auditApi, type ListAuditLogsParams } from '../api/audit-api';

export function useAuditQueryContext() {
  const status = useAuthStore((state) => state.status);
  const isTransitioningContext = useAuthStore(
    (state) => state.isTransitioningContext,
  );
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const scopeKey = deriveScopeKey({ user, activeOrganization });
  const isEnabled = status === 'authenticated' && !isTransitioningContext;

  return { scopeKey, isEnabled, activeOrganization };
}

export function useAuditLogsList(params: ListAuditLogsParams, enabled = true) {
  const { scopeKey, isEnabled } = useAuditQueryContext();

  const normalizedParams: Record<string, unknown> = {
    page: params.page,
    limit: params.limit,
    ...(params.organizationId ? { organizationId: params.organizationId } : {}),
    ...(params.actorUserId ? { actorUserId: params.actorUserId } : {}),
    ...(params.action ? { action: params.action } : {}),
    ...(params.entityType ? { entityType: params.entityType } : {}),
    ...(params.entityId ? { entityId: params.entityId } : {}),
    ...(params.from ? { from: params.from } : {}),
    ...(params.to ? { to: params.to } : {}),
  };

  return useQuery({
    queryKey: queryKeys.auditLogs.list(scopeKey, normalizedParams),
    queryFn: ({ signal }) => auditApi.listAuditLogs(params, signal),
    enabled: isEnabled && enabled,
  });
}

export function useAuditLogDetail(id: string | null) {
  const { scopeKey, isEnabled } = useAuditQueryContext();

  return useQuery({
    queryKey: queryKeys.auditLogs.detail(scopeKey, id ?? ''),
    queryFn: ({ signal }) => {
      if (!id) {
        return Promise.reject(
          new Error('Identificador del registro de auditoría requerido'),
        );
      }
      return auditApi.getAuditLog(id, signal);
    },
    enabled: isEnabled && Boolean(id),
  });
}

// keep types referenced for isolatedModules/lint friendliness in some setups
export type _AuditLogListResponse = AuditLogListResponse;
export type _AuditLogResponse = AuditLogResponse;
