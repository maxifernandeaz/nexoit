import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/api/client';
import type { OrganizationOption, UserSummary } from '@/api/generated';
import { isCurrentSessionEpoch, useAuthStore } from '@/stores/auth.store';
import {
  createAppQueryClient,
  resetTenantSessionCache,
  shouldRetryQuery,
} from './query-client';
import { deriveScopeKey, queryKeys } from './query-keys';

const userA: UserSummary = {
  id: 'user-a',
  email: 'a@nexoit.local',
  fullName: 'Usuario A',
  platformRole: null,
};

const userB: UserSummary = {
  id: 'user-b',
  email: 'b@nexoit.local',
  fullName: 'Usuario B',
  platformRole: null,
};

const platformUser: UserSummary = {
  id: 'user-platform',
  email: 'platform@nexoit.local',
  fullName: 'Platform Admin',
  platformRole: 'PLATFORM_ADMIN',
};

const orgMspAdmin: OrganizationOption = {
  id: 'org-1',
  name: 'Org 1',
  slug: 'org-1',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

const orgMspTech: OrganizationOption = {
  id: 'org-1',
  name: 'Org 1',
  slug: 'org-1',
  type: 'MSP',
  mspId: null,
  role: 'MSP_TECHNICIAN',
};

describe('query-keys & deriveScopeKey', () => {
  it('genera scopeKey compuesto diferenciando usuarios, roles en la misma organización, platform y anonymous', () => {
    expect(deriveScopeKey({ user: null, activeOrganization: null })).toBe(
      'anonymous',
    );
    expect(
      deriveScopeKey({ user: platformUser, activeOrganization: null }),
    ).toBe('user-platform:PLATFORM_ADMIN:platform');
    expect(deriveScopeKey({ user: userA, activeOrganization: null })).toBe(
      'user-a:none:anonymous',
    );

    const keyUserAAdmin = deriveScopeKey({
      user: userA,
      activeOrganization: orgMspAdmin,
    });
    const keyUserATech = deriveScopeKey({
      user: userA,
      activeOrganization: orgMspTech,
    });
    const keyUserBAdmin = deriveScopeKey({
      user: userB,
      activeOrganization: orgMspAdmin,
    });

    expect(keyUserAAdmin).toBe('user-a:MSP_ADMIN:org-1');
    expect(keyUserATech).toBe('user-a:MSP_TECHNICIAN:org-1');
    expect(keyUserBAdmin).toBe('user-b:MSP_ADMIN:org-1');

    expect(queryKeys.dashboard.summary(keyUserAAdmin)).not.toEqual(
      queryKeys.dashboard.summary(keyUserATech),
    );
    expect(queryKeys.dashboard.summary(keyUserAAdmin)).not.toEqual(
      queryKeys.dashboard.summary(keyUserBAdmin),
    );
  });

  it('aísla la clave de detalle de usuarios por organización objetivo', () => {
    const scopeKey = 'user-a:MSP_ADMIN:org-1';

    const detailOrgOne = queryKeys.users.detail(scopeKey, 'user-x', 'org-1');
    const detailOrgTwo = queryKeys.users.detail(scopeKey, 'user-x', 'org-2');

    expect(detailOrgOne).not.toEqual(detailOrgTwo);
  });
});

describe('query-client retry policy & resetTenantSessionCache', () => {
  beforeEach(() => {
    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 1,
      accessToken: 'token-1',
      expiresIn: 900,
      user: userA,
      activeOrganization: orgMspAdmin,
      organizations: [orgMspAdmin],
      isTransitioningContext: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('aplica política de reintentos: 0 en 4xx o abort, máximo 1 en red o 5xx', () => {
    expect(
      shouldRetryQuery(0, {
        status: 400,
        message: 'Bad Request',
        messages: ['Bad Request'],
        isNetworkError: false,
        isTimeout: false,
        isAborted: false,
      }),
    ).toBe(false);

    expect(
      shouldRetryQuery(0, {
        status: 401,
        message: 'Unauthorized',
        messages: ['Unauthorized'],
        isNetworkError: false,
        isTimeout: false,
        isAborted: false,
      }),
    ).toBe(false);

    expect(
      shouldRetryQuery(0, {
        status: 403,
        message: 'Forbidden',
        messages: ['Forbidden'],
        isNetworkError: false,
        isTimeout: false,
        isAborted: false,
      }),
    ).toBe(false);

    expect(
      shouldRetryQuery(0, {
        status: null,
        message: 'Solicitud cancelada',
        messages: [],
        isNetworkError: false,
        isTimeout: false,
        isAborted: true,
      }),
    ).toBe(false);

    expect(
      shouldRetryQuery(0, {
        status: null,
        message: 'No se pudo conectar',
        messages: ['No se pudo conectar'],
        isNetworkError: true,
        isTimeout: false,
        isAborted: false,
      }),
    ).toBe(true);
    expect(
      shouldRetryQuery(1, {
        status: null,
        message: 'No se pudo conectar',
        messages: ['No se pudo conectar'],
        isNetworkError: true,
        isTimeout: false,
        isAborted: false,
      }),
    ).toBe(false);

    expect(
      shouldRetryQuery(0, {
        status: 503,
        message: 'Servicio no disponible',
        messages: ['Servicio no disponible'],
        isNetworkError: false,
        isTimeout: false,
        isAborted: false,
      }),
    ).toBe(true);
    expect(
      shouldRetryQuery(1, {
        status: 503,
        message: 'Servicio no disponible',
        messages: ['Servicio no disponible'],
        isNetworkError: false,
        isTimeout: false,
        isAborted: false,
      }),
    ).toBe(false);

    const qc = createAppQueryClient();
    expect(qc.getDefaultOptions().mutations?.retry).toBe(0);
    expect(qc.getDefaultOptions().queries?.refetchOnWindowFocus).toBe(false);
  });

  it('ejecuta resetTenantSessionCache en el orden exacto manteniendo el bloqueo activo en cada fase e invalidando sessionEpoch previo', async () => {
    const qc = createAppQueryClient();
    const events: string[] = [];

    const capturedEpoch = useAuthStore.getState().sessionEpoch;
    expect(isCurrentSessionEpoch(capturedEpoch)).toBe(true);

    qc.setQueryData(queryKeys.dashboard.summary('user-a:MSP_ADMIN:org-1'), {
      totalAssets: 42,
    });

    const cancelSpy = vi
      .spyOn(qc, 'cancelQueries')
      .mockImplementation(async () => {
        expect(useAuthStore.getState().isTransitioningContext).toBe(true);
        expect(isCurrentSessionEpoch(capturedEpoch)).toBe(false);
        events.push('cancelQueries');
      });

    const originalClear = qc.clear.bind(qc);
    const clearSpy = vi.spyOn(qc, 'clear').mockImplementation(() => {
      expect(useAuthStore.getState().isTransitioningContext).toBe(true);
      expect(isCurrentSessionEpoch(capturedEpoch)).toBe(false);
      events.push('clear');
      originalClear();
    });

    await resetTenantSessionCache({
      queryClient: qc,
      applySessionTransition: () => {
        expect(useAuthStore.getState().isTransitioningContext).toBe(true);
        expect(isCurrentSessionEpoch(capturedEpoch)).toBe(false);
        useAuthStore.getState().clearSession();
        expect(useAuthStore.getState().isTransitioningContext).toBe(true);
        events.push('applySessionTransition');
      },
    });

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(events).toEqual([
      'cancelQueries',
      'applySessionTransition',
      'clear',
    ]);
    expect(useAuthStore.getState().isTransitioningContext).toBe(false);
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(isCurrentSessionEpoch(capturedEpoch)).toBe(false);
    expect(
      qc.getQueryData(queryKeys.dashboard.summary('user-a:MSP_ADMIN:org-1')),
    ).toBeUndefined();
  });

  it('limpia queryClient y libera isTransitioningContext si cancelQueries, applySessionTransition o queryClient.clear fallan', async () => {
    const qc1 = createAppQueryClient();
    qc1.setQueryData(['test', 'tenant-a'], { secret: 123 });
    vi.spyOn(qc1, 'cancelQueries').mockRejectedValue(
      new Error('cancel failure'),
    );

    await expect(
      resetTenantSessionCache({
        queryClient: qc1,
        applySessionTransition: vi.fn(),
      }),
    ).rejects.toThrow('cancel failure');

    expect(qc1.getQueryData(['test', 'tenant-a'])).toBeUndefined();
    expect(useAuthStore.getState().isTransitioningContext).toBe(false);

    const qc2 = createAppQueryClient();
    qc2.setQueryData(['test', 'tenant-b'], { secret: 456 });

    await expect(
      resetTenantSessionCache({
        queryClient: qc2,
        applySessionTransition: () => {
          throw new Error('transition failure');
        },
      }),
    ).rejects.toThrow('transition failure');

    expect(qc2.getQueryData(['test', 'tenant-b'])).toBeUndefined();
    expect(useAuthStore.getState().isTransitioningContext).toBe(false);

    const qc3 = createAppQueryClient();
    vi.spyOn(qc3, 'clear').mockImplementation(() => {
      expect(useAuthStore.getState().isTransitioningContext).toBe(true);
      throw new Error('clear failure');
    });

    await expect(
      resetTenantSessionCache({
        queryClient: qc3,
        applySessionTransition: () => {
          useAuthStore.getState().clearSession();
        },
      }),
    ).rejects.toThrow('clear failure');

    expect(useAuthStore.getState().isTransitioningContext).toBe(false);
  });

  it('propaga AbortSignal hacia apiClient al cancelar queries durante resetTenantSessionCache', async () => {
    const qc = createAppQueryClient();
    let abortedSignal: AbortSignal | undefined;
    let markAdapterStarted!: () => void;
    const adapterStarted = new Promise<void>((resolve) => {
      markAdapterStarted = resolve;
    });

    const pendingFetch = qc
      .fetchQuery({
        queryKey: queryKeys.assets.list('user-a:MSP_ADMIN:org-1'),
        queryFn: ({ signal }) =>
          apiClient.get('/assets', {
            signal,
            adapter: (config) =>
              new Promise((_resolve, reject) => {
                const reqSignal = config.signal as AbortSignal | undefined;
                abortedSignal = reqSignal;
                markAdapterStarted();
                reqSignal?.addEventListener('abort', () => {
                  reject(new DOMException('Aborted', 'AbortError'));
                });
              }),
          }),
      })
      .catch((error: unknown) => error);

    await adapterStarted;

    await resetTenantSessionCache({
      queryClient: qc,
      applySessionTransition: () => {
        useAuthStore.getState().clearSession();
      },
    });

    const rejection = await pendingFetch;
    expect(abortedSignal?.aborted).toBe(true);
    expect(rejection).toBeInstanceOf(Error);
  });
});
