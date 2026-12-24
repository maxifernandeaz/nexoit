import { apiClient } from '@/api/client';
import type {
  AcceptInvitationRequest,
  AcceptInvitationResponse,
  InvitationPreviewResponse,
  PreviewInvitationRequest,
} from '@/api/generated';

export const invitationAcceptApi = {
  async preview(token: string): Promise<InvitationPreviewResponse> {
    const body: PreviewInvitationRequest = { token };
    const response = await apiClient.post<InvitationPreviewResponse>(
      '/invitations/preview',
      body,
    );
    return response.data;
  },

  async accept(
    payload: AcceptInvitationRequest,
  ): Promise<AcceptInvitationResponse> {
    const body: AcceptInvitationRequest =
      payload.fullName !== undefined
        ? {
            token: payload.token,
            password: payload.password,
            fullName: payload.fullName,
          }
        : {
            token: payload.token,
            password: payload.password,
          };

    const response = await apiClient.post<AcceptInvitationResponse>(
      '/invitations/accept',
      body,
    );
    return response.data;
  },
};
