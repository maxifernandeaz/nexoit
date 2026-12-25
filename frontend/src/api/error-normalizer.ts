import axios from 'axios';
import { SessionLockError } from './session-coordinator';

export interface ApiError {
  status: number | null;
  message: string;
  messages: string[];
  isNetworkError: boolean;
  isTimeout: boolean;
  isAborted: boolean;
  retryAfterSeconds?: number | null;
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
    typeof candidate.isAborted === 'boolean' &&
    (candidate.retryAfterSeconds === undefined ||
      candidate.retryAfterSeconds === null ||
      typeof candidate.retryAfterSeconds === 'number')
  );
}

function readRetryAfterHeader(headers: unknown): string | null {
  if (typeof headers !== 'object' || headers === null) {
    return null;
  }

  const headerAccessor = headers as { get?: unknown };
  if (typeof headerAccessor.get === 'function') {
    const value = (headerAccessor as { get: (name: string) => unknown }).get(
      'retry-after',
    );
    if (typeof value === 'string') {
      return value;
    }
    if (typeof value === 'number') {
      return String(value);
    }
  }

  const record = headers as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() === 'retry-after') {
      if (typeof value === 'string') {
        return value;
      }
      if (typeof value === 'number') {
        return String(value);
      }
    }
  }

  return null;
}

function parseRetryAfterSeconds(rawHeader: string | null): number | null {
  if (rawHeader === null) {
    return null;
  }

  const trimmed = rawHeader.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : null;
  }

  const parsedDateMs = Date.parse(trimmed);
  if (Number.isNaN(parsedDateMs)) {
    return null;
  }

  const deltaSeconds = Math.ceil((parsedDateMs - Date.now()) / 1000);
  return deltaSeconds > 0 ? deltaSeconds : null;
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

  if (error instanceof SessionLockError) {
    return {
      status: null,
      message: error.message,
      messages: [error.message],
      isNetworkError: false,
      isTimeout: error.code === 'LOCK_TIMEOUT',
      isAborted: false,
    };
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

    const { status, data, headers } = error.response;
    const extracted = extractNestMessages(data, status);
    const rawRetryAfter = readRetryAfterHeader(headers);

    const normalizedError: ApiError = {
      status,
      message: extracted.message,
      messages: extracted.messages,
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    };

    if (status === 429 || rawRetryAfter !== null) {
      normalizedError.retryAfterSeconds = parseRetryAfterSeconds(rawRetryAfter);
    }

    return normalizedError;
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
