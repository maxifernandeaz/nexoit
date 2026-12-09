import { isApiError } from '@/api/error-normalizer';
import type { OrganizationOption } from '@/api/generated';
import {
  isValidOrganizationId,
  toTargetOrganizationContext,
  useTargetOrganizationDetail,
  type TargetOrganizationContext,
} from '@/features/organizations/hooks/use-target-organizations';
import { useAuthStore } from '@/stores/auth.store';

export interface AssetsTargetOrganizationResolution {
  organization: TargetOrganizationContext | null;
  isLoading: boolean;
  isError: boolean;
  isEmpty: boolean;
  error: unknown;
  discardedError: unknown;
  retry: () => void;
}

function fromOrganizationOption(
  organization: OrganizationOption,
): TargetOrganizationContext {
  return {
    id: organization.id,
    name: organization.name,
    slug: organization.slug,
    type: organization.type,
    status: 'ACTIVE',
  };
}

export function useAssetsTargetOrganization(
  rawOrganizationId: string | null,
): AssetsTargetOrganizationResolution {
  const status = useAuthStore((state) => state.status);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const isClientSession = activeOrganization?.type === 'CLIENT';
  const validRawId = isValidOrganizationId(rawOrganizationId)
    ? rawOrganizationId
    : null;

  const mspDetailQuery = useTargetOrganizationDetail(
    isClientSession ? null : validRawId,
  );

  const retry = () => {
    if (validRawId) {
      void mspDetailQuery.refetch();
    }
  };

  if (status !== 'authenticated' || !activeOrganization) {
    return {
      organization: null,
      isLoading: false,
      isError: false,
      isEmpty: true,
      error: null,
      discardedError: null,
      retry,
    };
  }

  if (isClientSession) {
    return {
      organization: fromOrganizationOption(activeOrganization),
      isLoading: false,
      isError: false,
      isEmpty: false,
      error: null,
      discardedError: null,
      retry,
    };
  }

  if (!validRawId) {
    return {
      organization: null,
      isLoading: false,
      isError: false,
      isEmpty: true,
      error: null,
      discardedError: null,
      retry,
    };
  }

  if (mspDetailQuery.isLoading) {
    return {
      organization: null,
      isLoading: true,
      isError: false,
      isEmpty: false,
      error: null,
      discardedError: null,
      retry,
    };
  }

  if (mspDetailQuery.isError) {
    const errorStatus = isApiError(mspDetailQuery.error)
      ? mspDetailQuery.error.status
      : null;
    const isDiscarded = errorStatus === 404 || errorStatus === 403;

    return {
      organization: null,
      isLoading: false,
      isError: !isDiscarded,
      isEmpty: isDiscarded,
      error: isDiscarded ? null : mspDetailQuery.error,
      discardedError: isDiscarded ? mspDetailQuery.error : null,
      retry,
    };
  }

  if (mspDetailQuery.data) {
    if (mspDetailQuery.data.type !== 'CLIENT') {
      return {
        organization: null,
        isLoading: false,
        isError: false,
        isEmpty: true,
        error: null,
        discardedError: null,
        retry,
      };
    }

    return {
      organization: toTargetOrganizationContext(mspDetailQuery.data),
      isLoading: false,
      isError: false,
      isEmpty: false,
      error: null,
      discardedError: null,
      retry,
    };
  }

  return {
    organization: null,
    isLoading: false,
    isError: false,
    isEmpty: true,
    error: null,
    discardedError: null,
    retry,
  };
}
