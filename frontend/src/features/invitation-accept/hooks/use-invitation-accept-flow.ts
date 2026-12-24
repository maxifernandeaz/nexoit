import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router';
import { isApiError, type ApiError } from '@/api/error-normalizer';
import type { InvitationPreviewResponse } from '@/api/generated';
import { invitationAcceptApi } from '../api/invitation-accept-api';
import { extractTokenFromHash } from '../lib/token-fragment';
import { isValidInvitationToken } from '../schemas/token-schema';

export type PreviewErrorKind = 'not_found' | 'rate_limited' | 'recoverable';

export interface PreviewErrorState {
  kind: PreviewErrorKind;
  message: string;
}

export type InvitationAcceptStep =
  | 'missing_token'
  | 'invalid_token'
  | 'validating'
  | 'preview_error'
  | 'valid';

function formatPreviewError(error: unknown): PreviewErrorState {
  const apiError: ApiError | null = isApiError(error) ? error : null;

  if (apiError?.status === 404) {
    return {
      kind: 'not_found',
      message:
        'La invitación no es válida o expiró. Pedí una nueva a tu administrador.',
    };
  }

  if (apiError?.status === 429) {
    const retryAfter = apiError.retryAfterSeconds;
    return {
      kind: 'rate_limited',
      message:
        retryAfter !== undefined && retryAfter !== null && retryAfter > 0
          ? `Demasiados intentos. Esperá ${retryAfter} segundos antes de volver a intentar.`
          : 'Demasiados intentos. Esperá un momento antes de volver a intentar.',
    };
  }

  return {
    kind: 'recoverable',
    message:
      apiError?.message ??
      'No pudimos validar la invitación. Intentá nuevamente.',
  };
}

export function useInvitationAcceptFlow() {
  const location = useLocation();
  const navigate = useNavigate();

  const [token, setToken] = useState<string | null>(() =>
    extractTokenFromHash(location.hash),
  );
  const lastPreviewedTokenRef = useRef<string | null>(null);

  const previewMutation = useMutation<
    InvitationPreviewResponse,
    unknown,
    string
  >({
    mutationFn: (invitationToken) =>
      invitationAcceptApi.preview(invitationToken),
    gcTime: 0,
    retry: false,
  });

  const { mutate: runPreview, reset: resetPreviewMutation } = previewMutation;

  useEffect(() => {
    const hashToken = extractTokenFromHash(location.hash);
    if (hashToken === null) {
      return;
    }

    setToken((current) => (current === hashToken ? current : hashToken));
    navigate(
      {
        pathname: location.pathname,
        search: location.search,
        hash: '',
      },
      { replace: true },
    );
  }, [location.hash, location.pathname, location.search, navigate]);

  useEffect(() => {
    if (token === null || !isValidInvitationToken(token)) {
      return;
    }

    if (lastPreviewedTokenRef.current === token) {
      return;
    }

    lastPreviewedTokenRef.current = token;
    runPreview(token);
  }, [runPreview, token]);

  const submitManualToken = useCallback(
    (rawToken: string) => {
      const normalized = rawToken.trim();
      lastPreviewedTokenRef.current = null;
      resetPreviewMutation();
      setToken(normalized);
    },
    [resetPreviewMutation],
  );

  const resetToken = useCallback(() => {
    lastPreviewedTokenRef.current = null;
    resetPreviewMutation();
    setToken(null);
  }, [resetPreviewMutation]);

  const retryPreview = useCallback(() => {
    if (token === null || !isValidInvitationToken(token)) {
      return;
    }
    lastPreviewedTokenRef.current = token;
    runPreview(token);
  }, [runPreview, token]);

  let step: InvitationAcceptStep = 'missing_token';
  if (token !== null) {
    if (!isValidInvitationToken(token)) {
      step = 'invalid_token';
    } else if (previewMutation.isSuccess) {
      step = 'valid';
    } else if (previewMutation.isError) {
      step = 'preview_error';
    } else {
      step = 'validating';
    }
  }

  return {
    step,
    token,
    preview: previewMutation.data ?? null,
    previewError: previewMutation.isError
      ? formatPreviewError(previewMutation.error)
      : null,
    isPreviewPending: previewMutation.isPending,
    submitManualToken,
    resetToken,
    retryPreview,
  };
}
