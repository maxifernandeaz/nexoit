import { isApiError } from '@/api/error-normalizer';

const dateTimeFormatter = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function formatOrganizationDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return '—';
  }
  return dateTimeFormatter.format(parsed);
}

export function formatOrganizationErrorMessage(
  error: unknown,
  fallback = 'Ocurrió un error inesperado al procesar la solicitud.',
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

  return error.message || fallback;
}
