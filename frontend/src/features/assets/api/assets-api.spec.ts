import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AssetListResponse, AssetResponse } from '@/api/generated';

const { mockGet, mockPost, mockPatch, mockDelete } = vi.hoisted(() => ({
  mockGet: vi.fn(),
  mockPost: vi.fn(),
  mockPatch: vi.fn(),
  mockDelete: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  apiClient: {
    get: mockGet,
    post: mockPost,
    patch: mockPatch,
    delete: mockDelete,
  },
}));

import { ASSETS_PAGE_SIZE, assetsApi } from './assets-api';

const baseOrganization = {
  id: 'org-1',
  name: 'Org 1',
  slug: 'org-1',
  status: 'ACTIVE' as const,
};

describe('assetsApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('listAssets calls GET /assets with query params and sends organizationId in query', async () => {
    const response: AssetListResponse = {
      items: [],
      meta: { page: 1, limit: ASSETS_PAGE_SIZE, total: 0, totalPages: 0 },
    };
    mockGet.mockResolvedValue({ data: response });

    const signal = new AbortController().signal;
    const result = await assetsApi.listAssets(
      {
        organizationId: 'org-1',
        page: 2,
        limit: ASSETS_PAGE_SIZE,
        category: 'LAPTOP',
        status: 'ACTIVE',
        unassigned: false,
        search: '  hello world  ',
      },
      signal,
    );

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet).toHaveBeenCalledWith('/assets', {
      params: {
        organizationId: 'org-1',
        page: 2,
        limit: ASSETS_PAGE_SIZE,
        category: 'LAPTOP',
        status: 'ACTIVE',
        unassigned: false,
        search: 'hello world',
      },
      signal,
    });
    expect(result).toEqual(response);
  });

  it('listAssets omits empty search and trims to 100 chars', async () => {
    const response: AssetListResponse = {
      items: [],
      meta: { page: 1, limit: ASSETS_PAGE_SIZE, total: 0, totalPages: 0 },
    };
    mockGet.mockResolvedValue({ data: response });

    const longSearch = 'a'.repeat(120);

    await assetsApi.listAssets({
      organizationId: 'org-1',
      page: 1,
      limit: ASSETS_PAGE_SIZE,
      search: '   ',
    });

    expect(mockGet).toHaveBeenLastCalledWith('/assets', {
      params: {
        organizationId: 'org-1',
        page: 1,
        limit: ASSETS_PAGE_SIZE,
      },
      signal: undefined,
    });

    await assetsApi.listAssets({
      organizationId: 'org-1',
      page: 1,
      limit: ASSETS_PAGE_SIZE,
      search: longSearch,
    });

    expect(mockGet).toHaveBeenLastCalledWith('/assets', {
      params: {
        organizationId: 'org-1',
        page: 1,
        limit: ASSETS_PAGE_SIZE,
        search: 'a'.repeat(100),
      },
      signal: undefined,
    });
  });

  it('listAssets does not send unassigned when undefined (AssignmentFilter ALL)', async () => {
    const response: AssetListResponse = {
      items: [],
      meta: { page: 1, limit: ASSETS_PAGE_SIZE, total: 0, totalPages: 0 },
    };
    mockGet.mockResolvedValue({ data: response });

    await assetsApi.listAssets({
      organizationId: 'org-1',
      page: 1,
      limit: ASSETS_PAGE_SIZE,
    });

    expect(mockGet).toHaveBeenCalledWith('/assets', {
      params: {
        organizationId: 'org-1',
        page: 1,
        limit: ASSETS_PAGE_SIZE,
      },
      signal: undefined,
    });
  });

  it('getAsset calls GET /assets/:id without organizationId', async () => {
    const asset: AssetResponse = {
      id: 'asset-1',
      organizationId: 'org-1',
      organization: baseOrganization,
      name: 'Laptop 1',
      assetTag: 'TAG-1',
      category: 'LAPTOP',
      status: 'ACTIVE',
      brand: null,
      model: null,
      serialNumber: null,
      location: null,
      notes: null,
      specifications: null,
      assignedUserId: null,
      assignedUser: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    mockGet.mockResolvedValue({ data: asset });

    const signal = new AbortController().signal;
    const result = await assetsApi.getAsset('asset-1', signal);

    expect(mockGet).toHaveBeenCalledWith('/assets/asset-1', { signal });
    expect(result).toEqual(asset);
  });

  it('createAsset posts body with organizationId and fields', async () => {
    const asset: AssetResponse = {
      id: 'asset-2',
      organizationId: 'org-1',
      organization: baseOrganization,
      name: 'New Asset',
      assetTag: null,
      category: 'WORKSTATION',
      status: 'ACTIVE',
      brand: null,
      model: null,
      serialNumber: null,
      location: null,
      notes: null,
      specifications: null,
      assignedUserId: null,
      assignedUser: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    mockPost.mockResolvedValue({ data: asset });

    const payload = {
      organizationId: 'org-1',
      name: 'New Asset',
      category: 'WORKSTATION' as const,
      status: 'ACTIVE' as const,
    };

    const result = await assetsApi.createAsset(payload);

    expect(mockPost).toHaveBeenCalledWith('/assets', payload);
    expect(result).toEqual(asset);
  });

  it('updateAsset patches /assets/:id with payload only (no organizationId)', async () => {
    const asset: AssetResponse = {
      id: 'asset-1',
      organizationId: 'org-1',
      organization: baseOrganization,
      name: 'Updated',
      assetTag: null,
      category: 'LAPTOP',
      status: 'ACTIVE',
      brand: null,
      model: null,
      serialNumber: null,
      location: null,
      notes: null,
      specifications: null,
      assignedUserId: null,
      assignedUser: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    };
    mockPatch.mockResolvedValue({ data: asset });

    const payload = { name: 'Updated' };
    const result = await assetsApi.updateAsset('asset-1', payload);

    expect(mockPatch).toHaveBeenCalledWith('/assets/asset-1', payload);
    expect(result).toEqual(asset);
  });

  it('deleteAsset calls DELETE /assets/:id', async () => {
    mockDelete.mockResolvedValue({});

    await assetsApi.deleteAsset('asset-1');

    expect(mockDelete).toHaveBeenCalledWith('/assets/asset-1');
  });
});
