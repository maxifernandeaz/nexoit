import { useCallback, useMemo } from 'react';
import { isApiError } from '@/api/error-normalizer';
import type { OrganizationStatus, OrganizationType } from '@/api/generated';
import {
  isValidOrganizationId,
  type TargetOrganizationContext,
  useTargetOrganizationDetail,
} from '@/features/organizations/hooks/use-target-organizations';
import { useAuthStore } from '@/stores/auth.store';
import { useAuditLogsList } from './use-audit-logs';

export interface AuditOrganizationFilterValue {
  id: string;
  name: string;
  slug: string | null;
  type: OrganizationType | null;
  status: OrganizationStatus | null;
  isDeleted: boolean;
}

export interface UseAuditOrganizationFilterResult {
  isMspSession: boolean;
  isMspAdmin: boolean;
  canSelectOrganization: boolean;
  requestedOrganizationId: string | null;
  isRequestedOrganizationIdInvalid: boolean;
  selectedOrganizationIdForQuery: string | undefined;
  selectedOrganization: AuditOrganizationFilterValue | null;
  shouldClearOrganizationParam: boolean;
  shouldShowInvalidOrganizationNotice: boolean;
  shouldShowOutOfScopeOrganizationNotice: boolean;
  isResolving: boolean;
  isError: boolean;
  error: unknown;
  retry: () => void;
}

function toFilterValueFromContext(
  organization: TargetOrganizationContext,
): AuditOrganizationFilterValue {
  return {
    id: organization.id,
    name: organization.name,
    slug: organization.slug,
    type: organization.type,
    status: organization.status,
    isDeleted: false,
  };
}

export function useAuditOrganizationFilter(
  rawOrganizationId: string | null | undefined,
): UseAuditOrganizationFilterResult {
  const status = useAuthStore((state) => state.status);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const isAuthenticated = status === 'authenticated';
  const isMspSession = isAuthenticated && activeOrganization?.type === 'MSP';
  const isMspAdmin = isMspSession && activeOrganization.role === 'MSP_ADMIN';
  const canSelectOrganization = isMspAdmin;

  const trimmedRaw =
    typeof rawOrganizationId === 'string' ? rawOrganizationId.trim() : '';
  const requestedOrganizationId = trimmedRaw.length > 0 ? trimmedRaw : null;
  const isRequestedOrganizationIdInvalid =
    requestedOrganizationId !== null &&
    !isValidOrganizationId(requestedOrganizationId);

  const validRequestedOrganizationId = isValidOrganizationId(
    requestedOrganizationId,
  )
    ? requestedOrganizationId
    : null;

  // In CLIENT session we must ignore ?organizationId and never send it.
  const selectedOrganizationIdForQuery =
    canSelectOrganization && validRequestedOrganizationId
      ? validRequestedOrganizationId
      : undefined;

  const detailQuery = useTargetOrganizationDetail(
    canSelectOrganization ? validRequestedOrganizationId : null,
  );

  const detailErrorStatus = isApiError(detailQuery.error)
    ? detailQuery.error.status
    : null;
  const detailUnavailable =
    detailQuery.isError &&
    (detailErrorStatus === 404 || detailErrorStatus === 403);

  // Probe when org detail is unavailable (404/403) to tolerate logically deleted
  // orgs that still have audit history (list 200), or when detail resolved OK to
  // detect out-of-scope/invalid-for-audit org ids (list 404) as required by SPEC 19.
  const probeListQuery = useAuditLogsList(
    {
      page: 1,
      limit: 1,
      ...(selectedOrganizationIdForQuery
        ? { organizationId: selectedOrganizationIdForQuery }
        : {}),
    },
    canSelectOrganization &&
      Boolean(selectedOrganizationIdForQuery) &&
      (detailUnavailable || detailQuery.isSuccess),
  );

  const probeErrorStatus = isApiError(probeListQuery.error)
    ? probeListQuery.error.status
    : null;
  const probeNotFound = probeListQuery.isError && probeErrorStatus === 404;

  const shouldClearOrganizationParam =
    canSelectOrganization &&
    (isRequestedOrganizationIdInvalid ||
      (Boolean(validRequestedOrganizationId) &&
        (detailUnavailable || detailQuery.isSuccess) &&
        probeNotFound));

  const shouldShowInvalidOrganizationNotice =
    canSelectOrganization && isRequestedOrganizationIdInvalid;

  // Out-of-scope notice when audit list denies existence in scope (detail 404 or detail ok).
  const shouldShowOutOfScopeOrganizationNotice =
    canSelectOrganization &&
    Boolean(validRequestedOrganizationId) &&
    (detailUnavailable || detailQuery.isSuccess) &&
    probeNotFound &&
    !isRequestedOrganizationIdInvalid;

  const selectedOrganization =
    useMemo<AuditOrganizationFilterValue | null>(() => {
      if (!canSelectOrganization || !validRequestedOrganizationId) {
        return null;
      }

      if (detailQuery.data) {
        return toFilterValueFromContext(detailQuery.data);
      }

      // Tolerate logically-deleted orgs: org detail unavailable but audit list 200.
      if (detailUnavailable && probeListQuery.data) {
        const fromList = probeListQuery.data.items.find(
          (item) => item.organization?.id === validRequestedOrganizationId,
        )?.organization;

        if (fromList) {
          return {
            id: fromList.id,
            name: fromList.name,
            slug: fromList.slug,
            type: fromList.type,
            status: fromList.status,
            isDeleted: fromList.isDeleted,
          };
        }

        return {
          id: validRequestedOrganizationId,
          name: 'Organización no disponible',
          slug: null,
          type: null,
          status: null,
          isDeleted: false,
        };
      }

      return null;
    }, [
      canSelectOrganization,
      detailUnavailable,
      detailQuery.data,
      probeListQuery.data,
      validRequestedOrganizationId,
    ]);

  const retry = useCallback(() => {
    if (!validRequestedOrganizationId || !canSelectOrganization) {
      return;
    }
    void detailQuery.refetch();
    if (detailUnavailable) {
      void probeListQuery.refetch();
    }
  }, [
    canSelectOrganization,
    detailUnavailable,
    detailQuery,
    probeListQuery,
    validRequestedOrganizationId,
  ]);

  const isResolving =
    canSelectOrganization &&
    Boolean(validRequestedOrganizationId) &&
    (detailQuery.isLoading ||
      ((detailUnavailable || detailQuery.isSuccess) &&
        probeListQuery.isLoading));

  // Fatal errors: detail non-404/403 errors, or probe non-404 errors only when probe is needed.
  const detailFatal = detailQuery.isError && !detailUnavailable;
  const probeFatal =
    (detailUnavailable || detailQuery.isSuccess) &&
    probeListQuery.isError &&
    !probeNotFound;

  return {
    isMspSession,
    isMspAdmin,
    canSelectOrganization,
    requestedOrganizationId,
    isRequestedOrganizationIdInvalid,
    selectedOrganizationIdForQuery,
    selectedOrganization,
    shouldClearOrganizationParam,
    shouldShowInvalidOrganizationNotice,
    shouldShowOutOfScopeOrganizationNotice,
    isResolving,
    isError: detailFatal || probeFatal,
    error: detailFatal
      ? detailQuery.error
      : probeFatal
        ? probeListQuery.error
        : null,
    retry,
  };
}
