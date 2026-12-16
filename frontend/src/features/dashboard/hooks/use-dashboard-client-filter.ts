import { isApiError } from '@/api/error-normalizer';
import type { OrganizationOption, OrganizationStatus } from '@/api/generated';
import {
  isValidOrganizationId,
  toTargetOrganizationContext,
  useTargetOrganizationDetail,
  type TargetOrganizationContext,
} from '@/features/organizations/hooks/use-target-organizations';
import { useAuthStore } from '@/stores/auth.store';

export type DashboardTargetOrganization = Omit<
  TargetOrganizationContext,
  'status'
> & {
  status: OrganizationStatus | null;
};

export interface DashboardClientFilterResolution {
  isMspSession: boolean;
  isMspAdmin: boolean;
  isMspTechnician: boolean;
  canSelectClient: boolean;
  hasInvalidOrganizationIdParam: boolean;
  selectedOrganizationId: string | null;
  selectedOrganization: DashboardTargetOrganization | null;
  technicianClientOptions: OrganizationOption[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  discardedError: unknown;
  retry: () => void;
}

function fromOrganizationOption(
  option: OrganizationOption,
): DashboardTargetOrganization {
  return {
    id: option.id,
    name: option.name,
    slug: option.slug,
    type: option.type,
    status: null,
  };
}

export function useDashboardClientFilter(
  rawOrganizationId: string | null,
): DashboardClientFilterResolution {
  const status = useAuthStore((state) => state.status);
  const isTransitioningContext = useAuthStore(
    (state) => state.isTransitioningContext,
  );
  const activeOrganization = useAuthStore((state) => state.activeOrganization);
  const organizations = useAuthStore((state) => state.organizations);

  const isAuthenticated =
    status === 'authenticated' && activeOrganization !== null;
  const isMspSession = isAuthenticated && activeOrganization.type === 'MSP';
  const isMspAdmin = isMspSession && activeOrganization.role === 'MSP_ADMIN';
  const isMspTechnician =
    isMspSession && activeOrganization.role === 'MSP_TECHNICIAN';

  const hasValidRawId = isValidOrganizationId(rawOrganizationId);
  const validRawId = hasValidRawId ? rawOrganizationId : null;
  const hasInvalidOrganizationIdParam =
    isMspSession && rawOrganizationId !== null && !hasValidRawId;

  // Solo MSP_ADMIN puede consultar GET /api/organizations/:id; MSP_TECHNICIAN recibe 403.
  const mspAdminDetailQuery = useTargetOrganizationDetail(
    isMspAdmin ? validRawId : null,
    isMspAdmin && !isTransitioningContext,
  );

  const technicianClientOptions = isMspTechnician
    ? organizations.filter((org) => org.type === 'CLIENT')
    : [];

  const retry = () => {
    if (isMspAdmin && validRawId) {
      void mspAdminDetailQuery.refetch();
    }
  };

  if (!isAuthenticated || !activeOrganization) {
    return {
      isMspSession: false,
      isMspAdmin: false,
      isMspTechnician: false,
      canSelectClient: false,
      hasInvalidOrganizationIdParam: false,
      selectedOrganizationId: null,
      selectedOrganization: null,
      technicianClientOptions: [],
      isLoading: false,
      isError: false,
      error: null,
      discardedError: null,
      retry,
    };
  }

  if (isTransitioningContext) {
    return {
      isMspSession,
      isMspAdmin,
      isMspTechnician,
      canSelectClient: isMspSession,
      hasInvalidOrganizationIdParam: false,
      selectedOrganizationId: null,
      selectedOrganization: null,
      technicianClientOptions,
      isLoading: true,
      isError: false,
      error: null,
      discardedError: null,
      retry,
    };
  }

  if (!isMspSession) {
    return {
      isMspSession: false,
      isMspAdmin: false,
      isMspTechnician: false,
      canSelectClient: false,
      hasInvalidOrganizationIdParam: false,
      selectedOrganizationId: activeOrganization.id,
      selectedOrganization: fromOrganizationOption(activeOrganization),
      technicianClientOptions: [],
      isLoading: false,
      isError: false,
      error: null,
      discardedError: null,
      retry,
    };
  }

  if (isMspTechnician) {
    const matchedOption = validRawId
      ? (technicianClientOptions.find((org) => org.id === validRawId) ?? null)
      : null;

    return {
      isMspSession: true,
      isMspAdmin: false,
      isMspTechnician: true,
      canSelectClient: true,
      hasInvalidOrganizationIdParam,
      selectedOrganizationId: validRawId,
      selectedOrganization: matchedOption
        ? fromOrganizationOption(matchedOption)
        : null,
      technicianClientOptions,
      isLoading: false,
      isError: false,
      error: null,
      discardedError: null,
      retry,
    };
  }

  if (!validRawId) {
    return {
      isMspSession: true,
      isMspAdmin: true,
      isMspTechnician: false,
      canSelectClient: true,
      hasInvalidOrganizationIdParam,
      selectedOrganizationId: null,
      selectedOrganization: null,
      technicianClientOptions: [],
      isLoading: false,
      isError: false,
      error: null,
      discardedError: null,
      retry,
    };
  }

  if (mspAdminDetailQuery.isLoading) {
    return {
      isMspSession: true,
      isMspAdmin: true,
      isMspTechnician: false,
      canSelectClient: true,
      hasInvalidOrganizationIdParam: false,
      selectedOrganizationId: validRawId,
      selectedOrganization: null,
      technicianClientOptions: [],
      isLoading: true,
      isError: false,
      error: null,
      discardedError: null,
      retry,
    };
  }

  if (mspAdminDetailQuery.isError) {
    const errorStatus = isApiError(mspAdminDetailQuery.error)
      ? mspAdminDetailQuery.error.status
      : null;
    const isDiscarded = errorStatus === 404 || errorStatus === 403;

    return {
      isMspSession: true,
      isMspAdmin: true,
      isMspTechnician: false,
      canSelectClient: true,
      hasInvalidOrganizationIdParam: false,
      selectedOrganizationId: isDiscarded ? null : validRawId,
      selectedOrganization: null,
      technicianClientOptions: [],
      isLoading: false,
      isError: !isDiscarded,
      error: isDiscarded ? null : mspAdminDetailQuery.error,
      discardedError: isDiscarded ? mspAdminDetailQuery.error : null,
      retry,
    };
  }

  if (mspAdminDetailQuery.data) {
    if (mspAdminDetailQuery.data.type !== 'CLIENT') {
      return {
        isMspSession: true,
        isMspAdmin: true,
        isMspTechnician: false,
        canSelectClient: true,
        hasInvalidOrganizationIdParam: false,
        selectedOrganizationId: null,
        selectedOrganization: null,
        technicianClientOptions: [],
        isLoading: false,
        isError: false,
        error: null,
        discardedError: null,
        retry,
      };
    }

    return {
      isMspSession: true,
      isMspAdmin: true,
      isMspTechnician: false,
      canSelectClient: true,
      hasInvalidOrganizationIdParam: false,
      selectedOrganizationId: mspAdminDetailQuery.data.id,
      selectedOrganization: toTargetOrganizationContext(
        mspAdminDetailQuery.data,
      ),
      technicianClientOptions: [],
      isLoading: false,
      isError: false,
      error: null,
      discardedError: null,
      retry,
    };
  }

  return {
    isMspSession: true,
    isMspAdmin: true,
    isMspTechnician: false,
    canSelectClient: true,
    hasInvalidOrganizationIdParam: false,
    selectedOrganizationId: null,
    selectedOrganization: null,
    technicianClientOptions: [],
    isLoading: false,
    isError: false,
    error: null,
    discardedError: null,
    retry,
  };
}
