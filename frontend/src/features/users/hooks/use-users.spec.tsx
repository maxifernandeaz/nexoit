import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrganizationOption, UserMemberResponse } from '@/api/generated';
import { createAppQueryClient } from '@/lib/query-client';
import { deriveScopeKey, queryKeys } from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth.store';
import { usersApi } from '../api/users-api';
import { useUpdateUserMembership } from './use-users';

const targetUserId = '11111111-1111-4111-8111-111111111111';
const orgOneId = '22222222-2222-4222-8222-222222222222';
const orgTwoId = '33333333-3333-4333-8333-333333333333';

const activeOrganization: OrganizationOption = {
  id: '44444444-4444-4444-8444-444444444444',
  name: 'MSP NexoIT',
  slug: 'msp-nexoit',
  type: 'MSP',
  mspId: null,
  role: 'MSP_ADMIN',
};

function buildMember(
  organizationId: string,
  isActive: boolean,
): UserMemberResponse {
  return {
    id: targetUserId,
    email: 'ana.garcia@acme.com',
    fullName: 'Ana García',
    userIsActive: true,
    membership: {
      id: '55555555-5555-4555-8555-555555555555',
      organizationId,
      role: 'CLIENT_USER',
      isActive,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };
}

describe('useUpdateUserMembership — aislamiento de caché por organización', () => {
  let queryClient: ReturnType<typeof createAppQueryClient>;
  let scopeKey: string;

  beforeEach(() => {
    const user = {
      id: 'user-a',
      email: 'admin@nexoit.local',
      fullName: 'Admin NexoIT',
      platformRole: null,
    };

    useAuthStore.setState({
      status: 'authenticated',
      sessionEpoch: 1,
      accessToken: 'token-1',
      expiresIn: 900,
      user,
      activeOrganization,
      organizations: [activeOrganization],
      isTransitioningContext: false,
    });

    scopeKey = deriveScopeKey({ user, activeOrganization });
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

  it('escribe el resultado en la organización objetivo sin sobrescribir la otra', async () => {
    const detailOrgOne = queryKeys.users.detail(
      scopeKey,
      targetUserId,
      orgOneId,
    );
    const detailOrgTwo = queryKeys.users.detail(
      scopeKey,
      targetUserId,
      orgTwoId,
    );

    const memberOrgOne = buildMember(orgOneId, true);
    const memberOrgTwo = buildMember(orgTwoId, true);
    queryClient.setQueryData(detailOrgOne, memberOrgOne);
    queryClient.setQueryData(detailOrgTwo, memberOrgTwo);

    const updatedMemberOrgOne = buildMember(orgOneId, false);
    const updateSpy = vi
      .spyOn(usersApi, 'updateUserMembership')
      .mockResolvedValue(updatedMemberOrgOne);

    const { result } = renderHook(() => useUpdateUserMembership(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({
        id: targetUserId,
        payload: { organizationId: orgOneId, isActive: false },
      });
    });

    expect(updateSpy).toHaveBeenCalledWith(targetUserId, {
      organizationId: orgOneId,
      isActive: false,
    });
    expect(queryClient.getQueryData(detailOrgOne)).toEqual(updatedMemberOrgOne);
    expect(queryClient.getQueryData(detailOrgTwo)).toEqual(memberOrgTwo);
  });
});
