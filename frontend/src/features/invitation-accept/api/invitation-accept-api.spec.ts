import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/api/client';
import type {
  AcceptInvitationResponse,
  InvitationPreviewResponse,
} from '@/api/generated';
import { invitationAcceptApi } from './invitation-accept-api';

vi.mock('@/api/client', () => ({
  apiClient: {
    post: vi.fn(),
  },
}));

describe('invitationAcceptApi', () => {
  const validToken = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE';

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('envía POST /invitations/preview con el token exacto', async () => {
    const previewResponse: InvitationPreviewResponse = {
      email: 'invitada@acme.com',
      organizationId: 'org-1',
      organizationName: 'Acme Corp',
      organizationType: 'CLIENT',
      role: 'CLIENT_USER',
      expiresAt: '2026-12-30T00:00:00.000Z',
      existingUser: false,
    };
    vi.mocked(apiClient.post).mockResolvedValueOnce({ data: previewResponse });

    const result = await invitationAcceptApi.preview(validToken);

    expect(apiClient.post).toHaveBeenCalledWith('/invitations/preview', {
      token: validToken,
    });
    expect(result).toEqual(previewResponse);
  });

  it('envía POST /invitations/accept con fullName para cuenta nueva y sin modificar password', async () => {
    const acceptResponse = {
      id: 'user-1',
      email: 'invitada@acme.com',
      fullName: 'Ana García',
      membership: {
        id: 'mem-1',
        organizationId: 'org-1',
        role: 'CLIENT_USER',
        isActive: true,
        createdAt: '2026-12-23T00:00:00.000Z',
      },
    } as unknown as AcceptInvitationResponse;
    vi.mocked(apiClient.post).mockResolvedValueOnce({ data: acceptResponse });

    const passwordWithSpaces = '  ClaveSegura!2026  ';
    const result = await invitationAcceptApi.accept({
      token: validToken,
      password: passwordWithSpaces,
      fullName: 'Ana García',
    });

    expect(apiClient.post).toHaveBeenCalledWith('/invitations/accept', {
      token: validToken,
      password: passwordWithSpaces,
      fullName: 'Ana García',
    });
    expect(result).toEqual(acceptResponse);
  });

  it('envía POST /invitations/accept sin fullName para cuenta existente', async () => {
    const acceptResponse = {
      id: 'user-1',
    } as unknown as AcceptInvitationResponse;
    vi.mocked(apiClient.post).mockResolvedValueOnce({ data: acceptResponse });

    await invitationAcceptApi.accept({
      token: validToken,
      password: '  actual123  ',
    });

    expect(apiClient.post).toHaveBeenCalledWith('/invitations/accept', {
      token: validToken,
      password: '  actual123  ',
    });
  });
});
