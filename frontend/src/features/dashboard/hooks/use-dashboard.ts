import { useQuery } from '@tanstack/react-query';
import { deriveScopeKey, queryKeys } from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth.store';
import { dashboardApi } from '../api/dashboard-api';

export function useDashboardQueryContext() {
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

export function useDashboardSummary(
  organizationId?: string | null,
  enabled = true,
) {
  const { scopeKey, isEnabled } = useDashboardQueryContext();
  const normalizedOrgId = organizationId?.trim() || undefined;

  return useQuery({
    queryKey: queryKeys.dashboard.summary(scopeKey, normalizedOrgId),
    queryFn: ({ signal }) =>
      dashboardApi.getDashboardSummary(
        normalizedOrgId ? { organizationId: normalizedOrgId } : undefined,
        signal,
      ),
    enabled: isEnabled && enabled,
  });
}
