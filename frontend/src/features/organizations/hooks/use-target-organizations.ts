import { useQuery } from '@tanstack/react-query';
import { isApiError } from '@/api/error-normalizer';
import type {
  OrganizationOption,
  OrganizationResponse,
  OrganizationStatus,
  OrganizationType,
} from '@/api/generated';
import { organizationsApi } from '@/features/organizations/api/organizations-api';
import { deriveScopeKey, queryKeys } from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth.store';

export const TARGET_ORGANIZATIONS_PAGE_SIZE = 20;
export const TARGET_ORGANIZATIONS_SEARCH_MAX_LENGTH = 100;

export interface TargetOrganizationContext {
  id: string;
  name: string;
  slug: string;
  type: OrganizationType;
  status: OrganizationStatus;
}

export interface TargetOrganizationsQuery {
  page: number;
  limit: number;
  search?: string;
}

export function toTargetOrganizationContext(
  organization: OrganizationResponse,
): TargetOrganizationContext {
  return {
    id: organization.id,
    name: organization.name,
    slug: organization.slug,
    type: organization.type,
    status: organization.status,
  };
}

function useTargetOrganizationQueryContext() {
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

function normalizeSearch(search?: string): string | undefined {
  const trimmed = search?.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.slice(0, TARGET_ORGANIZATIONS_SEARCH_MAX_LENGTH);
}

export function useTargetOrganizationsList(
  query: TargetOrganizationsQuery,
  enabled = true,
) {
  const { scopeKey, isEnabled } = useTargetOrganizationQueryContext();

  const page = Number.isInteger(query.page) && query.page >= 1 ? query.page : 1;
  const limit = query.limit;
  const search = normalizeSearch(query.search);

  const normalizedParams: Record<string, unknown> = {
    page,
    limit,
    ...(search ? { search } : {}),
  };

  return useQuery({
    queryKey: queryKeys.organizations.list(scopeKey, normalizedParams),
    queryFn: ({ signal }) =>
      organizationsApi.listOrganizations(
        { page, limit, ...(search ? { search } : {}) },
        signal,
      ),
    enabled: isEnabled && enabled,
  });
}

export function useTargetOrganizationDetail(id: string | null, enabled = true) {
  const { scopeKey, isEnabled } = useTargetOrganizationQueryContext();

  return useQuery({
    queryKey: queryKeys.organizations.detail(scopeKey, id ?? ''),
    queryFn: ({ signal }) => {
      if (!id) {
        return Promise.reject(
          new Error('Identificador de organización requerido'),
        );
      }
      return organizationsApi.getOrganization(id, signal);
    },
    enabled: isEnabled && enabled && Boolean(id),
  });
}

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidOrganizationId(
  value: string | null | undefined,
): value is string {
  return typeof value === 'string' && UUID_V4_PATTERN.test(value);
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

export interface TargetOrganizationResolution {
  organization: TargetOrganizationContext | null;
  isLoading: boolean;
  isError: boolean;
  isEmpty: boolean;
  error: unknown;
  fallbackError: unknown;
  usedFallback: boolean;
  retry: () => void;
}

function buildResolution(
  resolution: Omit<TargetOrganizationResolution, 'retry'>,
  retry: () => void,
): TargetOrganizationResolution {
  return { ...resolution, retry };
}

export function useTargetOrganizationResolution(
  rawOrganizationId: string | null,
): TargetOrganizationResolution {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const isPlatformAdmin = user?.platformRole === 'PLATFORM_ADMIN';
  const isMspAdmin =
    activeOrganization?.type === 'MSP' &&
    activeOrganization.role === 'MSP_ADMIN';
  const isClientAdmin =
    activeOrganization?.type === 'CLIENT' &&
    activeOrganization.role === 'CLIENT_ADMIN';

  const validRawId = isValidOrganizationId(rawOrganizationId)
    ? rawOrganizationId
    : null;

  const rawDetailQuery = useTargetOrganizationDetail(
    isClientAdmin ? null : validRawId,
  );

  const rawErrorStatus = isApiError(rawDetailQuery.error)
    ? rawDetailQuery.error.status
    : null;
  const rawMissing =
    rawDetailQuery.isError &&
    (rawErrorStatus === 404 || rawErrorStatus === 403);
  const rawFatal = rawDetailQuery.isError && !rawMissing;

  const needsDefault = !isClientAdmin && (validRawId === null || rawMissing);

  const listQuery = useTargetOrganizationsList(
    { page: 1, limit: TARGET_ORGANIZATIONS_PAGE_SIZE },
    isPlatformAdmin && needsDefault,
  );

  const firstPlatformOrganization =
    isPlatformAdmin && listQuery.data ? listQuery.data.items[0] : undefined;

  const defaultOrganizationId = isMspAdmin
    ? (activeOrganization?.id ?? null)
    : isPlatformAdmin
      ? (firstPlatformOrganization?.id ?? null)
      : null;

  const defaultDetailQuery = useTargetOrganizationDetail(
    needsDefault ? defaultOrganizationId : null,
    needsDefault,
  );

  const retry = () => {
    if (validRawId) {
      void rawDetailQuery.refetch();
    }
    if (needsDefault) {
      if (isPlatformAdmin) {
        void listQuery.refetch();
      }
      void defaultDetailQuery.refetch();
    }
  };

  if (status !== 'authenticated') {
    return buildResolution(
      {
        organization: null,
        isLoading: false,
        isError: false,
        isEmpty: true,
        error: null,
        fallbackError: null,
        usedFallback: false,
      },
      retry,
    );
  }

  if (isClientAdmin) {
    const organization = activeOrganization
      ? fromOrganizationOption(activeOrganization)
      : null;

    return buildResolution(
      {
        organization,
        isLoading: false,
        isError: false,
        isEmpty: organization === null,
        error: null,
        fallbackError: null,
        usedFallback: organization !== null && organization.id !== validRawId,
      },
      retry,
    );
  }

  if (validRawId) {
    if (rawDetailQuery.isLoading) {
      return buildResolution(
        {
          organization: null,
          isLoading: true,
          isError: false,
          isEmpty: false,
          error: null,
          fallbackError: null,
          usedFallback: false,
        },
        retry,
      );
    }

    if (rawDetailQuery.data) {
      return buildResolution(
        {
          organization: toTargetOrganizationContext(rawDetailQuery.data),
          isLoading: false,
          isError: false,
          isEmpty: false,
          error: null,
          fallbackError: null,
          usedFallback: false,
        },
        retry,
      );
    }

    if (rawFatal) {
      return buildResolution(
        {
          organization: null,
          isLoading: false,
          isError: true,
          isEmpty: false,
          error: rawDetailQuery.error,
          fallbackError: null,
          usedFallback: false,
        },
        retry,
      );
    }
  }

  if (isPlatformAdmin) {
    if (listQuery.isLoading) {
      return buildResolution(
        {
          organization: null,
          isLoading: true,
          isError: false,
          isEmpty: false,
          error: null,
          fallbackError: rawDetailQuery.error,
          usedFallback: false,
        },
        retry,
      );
    }

    if (listQuery.isError) {
      return buildResolution(
        {
          organization: null,
          isLoading: false,
          isError: true,
          isEmpty: false,
          error: listQuery.error,
          fallbackError: rawDetailQuery.error,
          usedFallback: false,
        },
        retry,
      );
    }

    if (!firstPlatformOrganization) {
      return buildResolution(
        {
          organization: null,
          isLoading: false,
          isError: false,
          isEmpty: true,
          error: null,
          fallbackError: rawDetailQuery.error,
          usedFallback: true,
        },
        retry,
      );
    }
  }

  if (!defaultOrganizationId) {
    return buildResolution(
      {
        organization: null,
        isLoading: false,
        isError: false,
        isEmpty: true,
        error: null,
        fallbackError: rawDetailQuery.error,
        usedFallback: validRawId === null,
      },
      retry,
    );
  }

  if (defaultDetailQuery.isLoading) {
    return buildResolution(
      {
        organization: null,
        isLoading: true,
        isError: false,
        isEmpty: false,
        error: null,
        fallbackError: rawDetailQuery.error,
        usedFallback: false,
      },
      retry,
    );
  }

  if (defaultDetailQuery.isError) {
    return buildResolution(
      {
        organization: null,
        isLoading: false,
        isError: true,
        isEmpty: false,
        error: defaultDetailQuery.error,
        fallbackError: rawDetailQuery.error,
        usedFallback: false,
      },
      retry,
    );
  }

  if (defaultDetailQuery.data) {
    return buildResolution(
      {
        organization: toTargetOrganizationContext(defaultDetailQuery.data),
        isLoading: false,
        isError: false,
        isEmpty: false,
        error: null,
        fallbackError: rawDetailQuery.error,
        usedFallback: true,
      },
      retry,
    );
  }

  return buildResolution(
    {
      organization: null,
      isLoading: false,
      isError: false,
      isEmpty: true,
      error: null,
      fallbackError: rawDetailQuery.error,
      usedFallback: validRawId === null,
    },
    retry,
  );
}
