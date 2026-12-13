import { isApiError } from '@/api/error-normalizer';
import type { OrganizationOption, OrganizationStatus } from '@/api/generated';
import {
  isValidOrganizationId,
  toTargetOrganizationContext,
  useTargetOrganizationDetail,
  type TargetOrganizationContext,
} from '@/features/organizations/hooks/use-target-organizations';
import { useAuthStore } from '@/stores/auth.store';

/**
 * Organización cliente objetivo de Inventario.
 *
 * `status` es `null` cuando la sesión no aporta el estado de la organización
 * (por ejemplo, la `activeOrganization` de una sesión `CLIENT`, que proviene de
 * `OrganizationOption` y no incluye `status`). `null` significa «estado no
 * verificado» y no debe confundirse con `SUSPENDED`: la autorización de
 * mutación se resuelve con la matriz de permisos y el estado disponible, y el
 * backend valida el estado real al ejecutar la operación.
 */
export type AssetsTargetOrganization = Omit<
  TargetOrganizationContext,
  'status'
> & {
  status: OrganizationStatus | null;
};

export interface AssetsTargetOrganizationResolution {
  organization: AssetsTargetOrganization | null;
  isLoading: boolean;
  isError: boolean;
  isEmpty: boolean;
  error: unknown;
  discardedError: unknown;
  retry: () => void;
}

function fromClientOrganization(
  organization: OrganizationOption,
): AssetsTargetOrganization {
  return {
    id: organization.id,
    name: organization.name,
    slug: organization.slug,
    type: organization.type,
    status: null,
  };
}

export function useAssetsTargetOrganization(
  rawOrganizationId: string | null,
): AssetsTargetOrganizationResolution {
  const status = useAuthStore((state) => state.status);
  const isTransitioningContext = useAuthStore(
    (state) => state.isTransitioningContext,
  );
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

  if (isTransitioningContext) {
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

  if (isClientSession) {
    return {
      organization: fromClientOrganization(activeOrganization),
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
