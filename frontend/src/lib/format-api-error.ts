import { isApiError } from '@/api/error-normalizer';

const DEFAULT_FALLBACK =
  'Ocurrió un error inesperado al procesar la solicitud.';

export function formatApiErrorMessage(
  error: unknown,
  fallback = DEFAULT_FALLBACK,
): string {
  if (!isApiError(error)) {
    return fallback;
  }

  if (error.status === 429) {
    const baseMessage =
      error.message || 'Demasiadas solicitudes en este momento.';
    if (
      typeof error.retryAfterSeconds === 'number' &&
      Number.isInteger(error.retryAfterSeconds) &&
      error.retryAfterSeconds > 0
    ) {
      return `${baseMessage} Esperá ${error.retryAfterSeconds} segundos antes de volver a intentar.`;
    }
    return baseMessage;
  }

  if (error.isTimeout) {
    return error.message || 'La solicitud excedió el tiempo de espera.';
  }

  if (error.isNetworkError) {
    return error.message || 'No se pudo conectar con el servidor.';
  }

  return error.message || fallback;
}
