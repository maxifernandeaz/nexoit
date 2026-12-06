import axios from 'axios';

export interface ApiError {
  status: number | null;
  message: string;
  messages: string[];
  isNetworkError: boolean;
  isTimeout: boolean;
  isAborted: boolean;
}

const HTTP_FALLBACK_MESSAGES: Record<number, string> = {
  400: 'Solicitud inválida',
  401: 'Sesión inválida o expirada',
  403: 'Acceso denegado',
  404: 'Recurso no encontrado',
  409: 'Conflicto con el estado actual del recurso',
  422: 'No se pudo procesar la solicitud',
  429: 'Demasiadas solicitudes',
};

function getHttpFallbackMessage(status: number): string {
  const mapped = HTTP_FALLBACK_MESSAGES[status];
  if (mapped) {
    return mapped;
  }
  if (status >= 500) {
    return 'Error interno del servidor';
  }
  return 'Ocurrió un error inesperado';
}

export function isApiError(value: unknown): value is ApiError {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return (
    (candidate.status === null || typeof candidate.status === 'number') &&
    typeof candidate.message === 'string' &&
    Array.isArray(candidate.messages) &&
    candidate.messages.every((item) => typeof item === 'string') &&
    typeof candidate.isNetworkError === 'boolean' &&
    typeof candidate.isTimeout === 'boolean' &&
    typeof candidate.isAborted === 'boolean'
  );
}

function isAbortError(error: unknown): boolean {
  if (axios.isCancel(error)) {
    return true;
  }
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const candidate = error as { code?: unknown; name?: unknown };
  return (
    candidate.code === 'ERR_CANCELED' ||
    candidate.name === 'CanceledError' ||
    candidate.name === 'AbortError'
  );
}

function extractNestMessages(
  data: unknown,
  status: number,
): {
  message: string;
  messages: string[];
} {
  if (typeof data === 'object' && data !== null && 'message' in data) {
    const rawMessage = (data as { message?: unknown }).message;

    if (Array.isArray(rawMessage)) {
      const sanitized = rawMessage
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter((item) => item.length > 0);

      if (sanitized.length > 0 && sanitized[0] !== undefined) {
        return {
          message: sanitized[0],
          messages: sanitized,
        };
      }

      return {
        message: getHttpFallbackMessage(status),
        messages: [],
      };
    }

    if (typeof rawMessage === 'string' && rawMessage.trim().length > 0) {
      const normalized = rawMessage.trim();
      return {
        message: normalized,
        messages: [normalized],
      };
    }
  }

  const fallback = getHttpFallbackMessage(status);
  return {
    message: fallback,
    messages: [fallback],
  };
}

export function normalizeApiError(error: unknown): ApiError {
  if (isApiError(error)) {
    return error;
  }

  if (isAbortError(error)) {
    return {
      status: null,
      message: 'Solicitud cancelada',
      messages: [],
      isNetworkError: false,
      isTimeout: false,
      isAborted: true,
    };
  }

  if (axios.isAxiosError(error)) {
    if (!error.response) {
      if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
        const timeoutMessage = 'La solicitud excedió el tiempo de espera';
        return {
          status: null,
          message: timeoutMessage,
          messages: [timeoutMessage],
          isNetworkError: true,
          isTimeout: true,
          isAborted: false,
        };
      }

      const networkMessage = 'No se pudo conectar con el servidor';
      return {
        status: null,
        message: networkMessage,
        messages: [networkMessage],
        isNetworkError: true,
        isTimeout: false,
        isAborted: false,
      };
    }

    const { status, data } = error.response;
    const extracted = extractNestMessages(data, status);

    return {
      status,
      message: extracted.message,
      messages: extracted.messages,
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    };
  }

  return {
    status: null,
    message: 'Ocurrió un error inesperado',
    messages: [],
    isNetworkError: false,
    isTimeout: false,
    isAborted: false,
  };
}
