import type { SessionResponse } from '@/api/generated';
import { useAuthStore } from '@/stores/auth.store';
import { authClient } from './auth-client';
import { normalizeApiError, type ApiError } from './error-normalizer';
import { runWithSessionLock } from './session-coordinator';

export type SessionInvalidatedHandler = (
  reason: ApiError,
) => void | Promise<void>;

export type OrganizationSelectionRequiredHandler = (
  session: SessionResponse,
) => void | Promise<void>;

let inFlightRefresh: Promise<SessionResponse> | null = null;
let sessionInvalidatedHandler: SessionInvalidatedHandler | null = null;
let organizationSelectionRequiredHandler: OrganizationSelectionRequiredHandler | null =
  null;

export function registerSessionInvalidatedHandler(
  handler: SessionInvalidatedHandler,
): () => void {
  sessionInvalidatedHandler = handler;
  return () => {
    if (sessionInvalidatedHandler === handler) {
      sessionInvalidatedHandler = null;
    }
  };
}

export function registerOrganizationSelectionRequiredHandler(
  handler: OrganizationSelectionRequiredHandler,
): () => void {
  organizationSelectionRequiredHandler = handler;
  return () => {
    if (organizationSelectionRequiredHandler === handler) {
      organizationSelectionRequiredHandler = null;
    }
  };
}

async function executeRefresh(): Promise<SessionResponse> {
  try {
    const session = await runWithSessionLock(async () => {
      const response = await authClient.post<SessionResponse>('/auth/refresh');
      const nextSession = response.data;

      useAuthStore.getState().setSession(nextSession);
      return nextSession;
    });

    if (session.requiresOrganizationSelection || session.accessToken === null) {
      if (organizationSelectionRequiredHandler) {
        await organizationSelectionRequiredHandler(session);
      }
    }

    return session;
  } catch (error: unknown) {
    const apiError = normalizeApiError(error);

    if (apiError.status === 401) {
      useAuthStore.getState().clearSession();
      if (sessionInvalidatedHandler) {
        await sessionInvalidatedHandler(apiError);
      }
    }

    return Promise.reject(apiError);
  } finally {
    inFlightRefresh = null;
  }
}

export function refreshSession(): Promise<SessionResponse> {
  if (inFlightRefresh !== null) {
    return inFlightRefresh;
  }

  inFlightRefresh = executeRefresh();
  return inFlightRefresh;
}
