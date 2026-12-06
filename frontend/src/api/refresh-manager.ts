import type { SessionResponse } from '@/api/generated';
import { normalizeApiError } from './error-normalizer';

/**
 * Stub mínimo para Bloque 4.
 * La implementación single-flight y los callbacks desacoplados se completan en el Bloque 5.
 */
export function refreshSession(): Promise<SessionResponse> {
  return Promise.reject(
    normalizeApiError(new Error('refreshSession no implementado aún')),
  );
}
