import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AssetListResponse,
  AssetResponse,
  OrganizationOption,
  UserSummary,
} from '@/api/generated';
import { createAppQueryClient } from '@/lib/query-client';
import { deriveScopeKey, queryKeys } from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth.store';
import { assetsApi } from '../api/assets-api';
import { useCreateAsset, useDeleteAsset, useUpdateAsset } from './use-assets';

const orgAId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const orgBId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const assetId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const user: UserSummary = {
  id: 'user-a',
  email: 'admin@nexoit.local',
  fullName: 'Admin NexoIT',
  platformRole: null,
};

const orgA: OrganizationOption = {
  id: orgAId,
  name: 'Cliente A',
  slug: 'cliente-a',
  type: 'CLIENT',
  mspId: 'msp-1',
  role: 'MSP_ADMIN',
};

const orgB: OrganizationOption = {
  id: orgBId,
  name: 'Cliente B',
  slug: 'cliente-b',
  type: 'CLIENT',
  mspId: 'msp-1',
  role: 'MSP_ADMIN',
};

const scopeKeyA = deriveScopeKey({ user, activeOrganization: orgA });
const scopeKeyB = deriveScopeKey({ user, activeOrganization: orgB });

function buildAsset(organizationId: string): AssetResponse {
  return {
    id: assetId,
    organizationId,
    organization: {
      id: organizationId,
      name: 'Cliente',
      slug: 'cliente',
      status: 'ACTIVE',
    },
    name: 'Laptop Dell',
    category: 'LAPTOP',
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function listKey(scopeKey: string, organizationId: string) {
  return queryKeys.assets.list(scopeKey, {
    organizationId,
    page: 1,
    limit: 20,
  });
}

const emptyList: AssetListResponse = {
  items: [],
  meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('mutaciones de assets — aislamiento de caché por scope', () => {
  let queryClient: ReturnType<typeof createAppQueryClient>;

  beforeEach(() => {
    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 1,
      accessToken: 'token-1',
      expiresIn: 900,
      user,
      activeOrganization: orgA,
      organizations: [orgA, orgB],
      isTransitioningContext: false,
    });
    queryClient = createAppQueryClient();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
  });

  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  }

  function switchToOrgB() {
    act(() => {
      useAuthStore.setState({ activeOrganization: orgB });
    });
  }

  it('create iniciado en A y resuelto tras cambiar a B no invalida la caché de B', async () => {
    const pending = deferred<AssetResponse>();
    const createSpy = vi
      .spyOn(assetsApi, 'createAsset')
      .mockReturnValue(pending.promise);

    const seededB = buildAsset(orgBId);
    queryClient.setQueryData(listKey(scopeKeyB, orgBId), {
      ...emptyList,
      items: [seededB],
    });

    const { result } = renderHook(() => useCreateAsset(), { wrapper });

    let mutation!: Promise<AssetResponse>;
    await act(async () => {
      mutation = result.current.mutateAsync({
        name: 'Nuevo',
        organizationId: orgAId,
        category: 'LAPTOP',
        status: 'ACTIVE',
      });
      await vi.waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    });

    switchToOrgB();

    await act(async () => {
      pending.resolve(buildAsset(orgAId));
      await mutation;
    });

    expect(queryClient.getQueryData(listKey(scopeKeyB, orgBId))).toEqual({
      ...emptyList,
      items: [seededB],
    });
    expect(
      queryClient.getQueryState(listKey(scopeKeyB, orgBId))?.isInvalidated,
    ).toBe(false);
  });

  it('create en el mismo scope invalida la lista del scope de origen', async () => {
    const created = buildAsset(orgAId);
    const createSpy = vi
      .spyOn(assetsApi, 'createAsset')
      .mockResolvedValue(created);
    queryClient.setQueryData(listKey(scopeKeyA, orgAId), emptyList);

    const { result } = renderHook(() => useCreateAsset(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({
        name: 'Nuevo',
        organizationId: orgAId,
        category: 'LAPTOP',
        status: 'ACTIVE',
      });
    });

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(
      queryClient.getQueryState(listKey(scopeKeyA, orgAId))?.isInvalidated,
    ).toBe(true);
  });

  it('update iniciado en A y resuelto tras cambiar a B no escribe ni invalida la caché de B', async () => {
    const pending = deferred<AssetResponse>();
    const updateSpy = vi
      .spyOn(assetsApi, 'updateAsset')
      .mockReturnValue(pending.promise);

    const detailB = buildAsset(orgBId);
    queryClient.setQueryData(
      queryKeys.assets.detail(scopeKeyB, assetId),
      detailB,
    );
    queryClient.setQueryData(listKey(scopeKeyB, orgBId), {
      ...emptyList,
      items: [detailB],
    });

    const { result } = renderHook(() => useUpdateAsset(), { wrapper });

    let mutation!: Promise<AssetResponse>;
    await act(async () => {
      mutation = result.current.mutateAsync({
        id: assetId,
        payload: { name: 'Renombrado' },
      });
      await vi.waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    });

    switchToOrgB();

    await act(async () => {
      pending.resolve(buildAsset(orgAId));
      await mutation;
    });

    expect(
      queryClient.getQueryData(queryKeys.assets.detail(scopeKeyB, assetId)),
    ).toEqual(detailB);
    expect(
      queryClient.getQueryState(listKey(scopeKeyB, orgBId))?.isInvalidated,
    ).toBe(false);
  });

  it('update en el mismo scope escribe el detalle e invalida la lista', async () => {
    const updated = buildAsset(orgAId);
    vi.spyOn(assetsApi, 'updateAsset').mockResolvedValue(updated);
    queryClient.setQueryData(
      queryKeys.assets.detail(scopeKeyA, assetId),
      buildAsset(orgAId),
    );
    queryClient.setQueryData(listKey(scopeKeyA, orgAId), emptyList);

    const { result } = renderHook(() => useUpdateAsset(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({
        id: assetId,
        payload: { name: 'Renombrado' },
      });
    });

    expect(
      queryClient.getQueryData(queryKeys.assets.detail(scopeKeyA, assetId)),
    ).toEqual(updated);
    expect(
      queryClient.getQueryState(listKey(scopeKeyA, orgAId))?.isInvalidated,
    ).toBe(true);
  });

  it('delete iniciado en A y resuelto tras cambiar a B no elimina ni invalida la caché de B', async () => {
    const pending = deferred<void>();
    const deleteSpy = vi
      .spyOn(assetsApi, 'deleteAsset')
      .mockReturnValue(pending.promise);

    const detailB = buildAsset(orgBId);
    queryClient.setQueryData(
      queryKeys.assets.detail(scopeKeyB, assetId),
      detailB,
    );
    queryClient.setQueryData(listKey(scopeKeyB, orgBId), {
      ...emptyList,
      items: [detailB],
    });

    const { result } = renderHook(() => useDeleteAsset(), { wrapper });

    let mutation!: Promise<void>;
    await act(async () => {
      mutation = result.current.mutateAsync(assetId);
      await vi.waitFor(() => expect(deleteSpy).toHaveBeenCalledTimes(1));
    });

    switchToOrgB();

    await act(async () => {
      pending.resolve();
      await mutation;
    });

    expect(
      queryClient.getQueryData(queryKeys.assets.detail(scopeKeyB, assetId)),
    ).toEqual(detailB);
    expect(
      queryClient.getQueryState(listKey(scopeKeyB, orgBId))?.isInvalidated,
    ).toBe(false);
  });

  it('delete en el mismo scope elimina el detalle e invalida la lista', async () => {
    vi.spyOn(assetsApi, 'deleteAsset').mockResolvedValue(undefined);
    queryClient.setQueryData(
      queryKeys.assets.detail(scopeKeyA, assetId),
      buildAsset(orgAId),
    );
    queryClient.setQueryData(listKey(scopeKeyA, orgAId), emptyList);

    const { result } = renderHook(() => useDeleteAsset(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(assetId);
    });

    expect(
      queryClient.getQueryData(queryKeys.assets.detail(scopeKeyA, assetId)),
    ).toBeUndefined();
    expect(
      queryClient.getQueryState(listKey(scopeKeyA, orgAId))?.isInvalidated,
    ).toBe(true);
  });
});
