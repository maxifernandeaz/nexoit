import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router';
import { isApiError, type ApiError } from '@/api/error-normalizer';
import type {
  AcceptInvitationRequest,
  AcceptInvitationResponse,
  InvitationPreviewResponse,
} from '@/api/generated';
import { useAuthStore } from '@/stores/auth.store';
import { invitationAcceptApi } from '../api/invitation-accept-api';
import { extractTokenFromHash } from '../lib/token-fragment';
import { isValidInvitationToken } from '../schemas/token-schema';

export type PreviewErrorKind = 'not_found' | 'rate_limited' | 'recoverable';

export interface PreviewErrorState {
  kind: PreviewErrorKind;
  message: string;
}

export type AcceptErrorKind =
  | 'validation'
  | 'invalid_credentials'
  | 'conflict'
  | 'not_found'
  | 'rate_limited'
  | 'uncertain';

export interface AcceptErrorState {
  kind: AcceptErrorKind;
  message: string;
  messages: string[];
}

export type InvitationAcceptStep =
  | 'missing_token'
  | 'invalid_token'
  | 'validating'
  | 'preview_error'
  | 'valid'
  | 'accepted';

function formatRateLimitMessage(apiError: ApiError): string {
  const retryAfter = apiError.retryAfterSeconds;
  return retryAfter !== undefined && retryAfter !== null && retryAfter > 0
    ? `Demasiados intentos. Esperá ${retryAfter} segundos antes de volver a intentar.`
    : 'Demasiados intentos. Esperá un momento antes de volver a intentar.';
}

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
    return {
      kind: 'rate_limited',
      message: formatRateLimitMessage(apiError),
    };
  }

  return {
    kind: 'recoverable',
    message:
      apiError?.message ??
      'No pudimos validar la invitación. Intentá nuevamente.',
  };
}

function formatAcceptError(
  error: unknown,
  existingUser: boolean,
): AcceptErrorState {
  const apiError: ApiError | null = isApiError(error) ? error : null;

  if (
    !apiError ||
    apiError.isNetworkError ||
    apiError.isTimeout ||
    (apiError.status !== null && apiError.status >= 500)
  ) {
    return {
      kind: 'uncertain',
      message: 'No pudimos confirmar el resultado.',
      messages: ['No pudimos confirmar el resultado.'],
    };
  }

  if (apiError.status === 404) {
    return {
      kind: 'not_found',
      message:
        'La invitación no es válida o expiró. Pedí una nueva a tu administrador.',
      messages: [
        'La invitación no es válida o expiró. Pedí una nueva a tu administrador.',
      ],
    };
  }

  if (apiError.status === 429) {
    const message = formatRateLimitMessage(apiError);
    return {
      kind: 'rate_limited',
      message,
      messages: [message],
    };
  }

  if (apiError.status === 401 && existingUser) {
    return {
      kind: 'invalid_credentials',
      message: apiError.message,
      messages: apiError.messages,
    };
  }

  if (apiError.status === 409) {
    return {
      kind: 'conflict',
      message: apiError.message,
      messages: apiError.messages,
    };
  }

  return {
    kind: 'validation',
    message: apiError.message,
    messages:
      apiError.messages.length > 0 ? apiError.messages : [apiError.message],
  };
}

export function useInvitationAcceptFlow() {
  const location = useLocation();
  const navigate = useNavigate();

  const [token, setToken] = useState<string | null>(() =>
    extractTokenFromHash(location.hash),
  );
  const [prevHash, setPrevHash] = useState(location.hash);
  const [acceptError, setAcceptError] = useState<AcceptErrorState | null>(null);
  const [switchedToExistingNotice, setSwitchedToExistingNotice] = useState<
    string | null
  >(null);
  const [passwordClearVersion, setPasswordClearVersion] = useState(0);

  const lastPreviewedTokenRef = useRef<string | null>(null);

  const hashToken = extractTokenFromHash(location.hash);
  if (location.hash !== prevHash) {
    setPrevHash(location.hash);
    if (hashToken !== null) {
      setToken(hashToken);
      setAcceptError(null);
      setSwitchedToExistingNotice(null);
    }
  }

  useEffect(() => {
    return useAuthStore.subscribe((state, prevState) => {
      if (
        (prevState.status === 'authenticated' ||
          prevState.status === 'pending_organization') &&
        state.status === 'unauthenticated'
      ) {
        setPasswordClearVersion((version) => version + 1);
      }
    });
  }, []);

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

  const acceptMutation = useMutation<
    AcceptInvitationResponse,
    unknown,
    AcceptInvitationRequest
  >({
    mutationFn: (payload) => invitationAcceptApi.accept(payload),
    gcTime: 0,
    retry: false,
  });

  const {
    mutate: runPreview,
    mutateAsync: runPreviewAsync,
    reset: resetPreviewMutation,
  } = previewMutation;
  const { mutateAsync: runAcceptAsync, reset: resetAcceptMutation } =
    acceptMutation;

  useEffect(() => {
    if (hashToken === null) {
      return;
    }

    resetAcceptMutation();
    navigate(
      {
        pathname: location.pathname,
        search: location.search,
        hash: '',
      },
      { replace: true },
    );
  }, [
    hashToken,
    location.pathname,
    location.search,
    navigate,
    resetAcceptMutation,
  ]);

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
      setAcceptError(null);
      setSwitchedToExistingNotice(null);
      resetPreviewMutation();
      resetAcceptMutation();
      setToken(normalized);
    },
    [resetAcceptMutation, resetPreviewMutation],
  );

  const resetToken = useCallback(() => {
    lastPreviewedTokenRef.current = null;
    setAcceptError(null);
    setSwitchedToExistingNotice(null);
    resetPreviewMutation();
    resetAcceptMutation();
    setToken(null);
  }, [resetAcceptMutation, resetPreviewMutation]);

  const retryPreview = useCallback(() => {
    if (token === null || !isValidInvitationToken(token)) {
      return;
    }
    setAcceptError(null);
    setSwitchedToExistingNotice(null);
    lastPreviewedTokenRef.current = token;
    runPreview(token);
  }, [runPreview, token]);

  const submitAccept = useCallback(
    async (values: { password: string; fullName?: string }) => {
      const currentPreview = previewMutation.data;
      if (
        token === null ||
        !currentPreview ||
        acceptMutation.isPending ||
        previewMutation.isPending
      ) {
        return;
      }

      setAcceptError(null);
      setSwitchedToExistingNotice(null);

      try {
        await runAcceptAsync(
          currentPreview.existingUser
            ? { token, password: values.password }
            : {
                token,
                password: values.password,
                fullName: values.fullName,
              },
        );
        setPasswordClearVersion((version) => version + 1);
      } catch (error) {
        const apiError = isApiError(error) ? error : null;

        if (
          !currentPreview.existingUser &&
          (apiError?.status === 401 || apiError?.status === 409)
        ) {
          try {
            const refreshedPreview = await runPreviewAsync(token);
            if (refreshedPreview.existingUser) {
              setPasswordClearVersion((version) => version + 1);
              setSwitchedToExistingNotice(
                'Ya existe una cuenta con este email. Ingresá tu contraseña actual.',
              );
              return;
            }
          } catch {
            // Si el re-preview falla (p. ej. 404, 429 o red), previewMutation pasa a error y la UI lo refleja.
            return;
          }
        }

        setAcceptError(formatAcceptError(error, currentPreview.existingUser));
      }
    },
    [
      acceptMutation.isPending,
      previewMutation.data,
      previewMutation.isPending,
      runAcceptAsync,
      runPreviewAsync,
      token,
    ],
  );

  let step: InvitationAcceptStep = 'missing_token';
  if (token !== null) {
    if (!isValidInvitationToken(token)) {
      step = 'invalid_token';
    } else if (acceptMutation.isSuccess && previewMutation.isSuccess) {
      step = 'accepted';
    } else if (previewMutation.isError) {
      step = 'preview_error';
    } else if (previewMutation.isSuccess) {
      step = 'valid';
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
    acceptError,
    switchedToExistingNotice,
    passwordClearVersion,
    isPreviewPending: previewMutation.isPending,
    isAcceptPending: acceptMutation.isPending,
    submitManualToken,
    resetToken,
    retryPreview,
    submitAccept,
  };
}
