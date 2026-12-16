import { apiClient } from '@/api/client';
import type { DashboardResponse, GetDashboardQuery } from '@/api/generated';

function buildDashboardQuery(
  query?: GetDashboardQuery,
): GetDashboardQuery | undefined {
  const organizationId = query?.organizationId?.trim();
  if (!organizationId) {
    return undefined;
  }

  return { organizationId };
}

/**
 * Obtiene el resumen operativo del dashboard para la sesión actual o un cliente MSP.
 */
export async function getDashboardSummary(
  query?: GetDashboardQuery,
  signal?: AbortSignal,
): Promise<DashboardResponse> {
  const params = buildDashboardQuery(query);
  const response = await apiClient.get<DashboardResponse>('/dashboard', {
    ...(params ? { params } : {}),
    signal,
  });
  return response.data;
}

export const dashboardApi = {
  getDashboardSummary,
};
