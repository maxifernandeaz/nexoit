import { AxiosError, AxiosHeaders, CanceledError } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeApiError, type ApiError } from './error-normalizer';
import { SessionLockError } from './session-coordinator';

function makeAxiosResponseError(
  status: number,
  data: unknown,
  headerValues?: Record<string, string>,
): AxiosError<unknown> {
  const headers = new AxiosHeaders(headerValues);
  return new AxiosError(
    `Request failed with status code ${status}`,
    'ERR_BAD_REQUEST',
    { headers },
    {},
    {
      status,
      statusText: 'Error',
      headers,
      config: { headers },
      data,
    },
  );
}

describe('normalizeApiError', () => {
  it('normaliza errores de validación 400 con arreglo de mensajes NestJS', () => {
    const error = makeAxiosResponseError(400, {
      statusCode: 400,
      message: ['  El email es obligatorio  ', '', 'La contraseña es corta'],
      error: 'Bad Request',
    });

    const normalized = normalizeApiError(error);

    expect(normalized).toEqual({
      status: 400,
      message: 'El email es obligatorio',
      messages: ['El email es obligatorio', 'La contraseña es corta'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    });
  });

  it('normaliza respuestas estándar NestJS { statusCode, message } incluyendo 401 de JwtAuthGuard', () => {
    const error = makeAxiosResponseError(401, {
      statusCode: 401,
      message: 'Token de acceso inválido o expirado.',
      error: 'Unauthorized',
    });

    const normalized = normalizeApiError(error);

    expect(normalized).toEqual({
      status: 401,
      message: 'Token de acceso inválido o expirado.',
      messages: ['Token de acceso inválido o expirado.'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    });
  });

  it('usa fallback en español cuando la respuesta HTTP no tiene data.message interpretable', () => {
    const error = makeAxiosResponseError(502, '<html>Bad Gateway</html>');

    const normalized = normalizeApiError(error);

    expect(normalized).toEqual({
      status: 502,
      message: 'Error interno del servidor',
      messages: ['Error interno del servidor'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    });
  });

  it('normaliza fallos de red sin respuesta HTTP', () => {
    const headers = new AxiosHeaders();
    const error = new AxiosError('Network Error', 'ERR_NETWORK', { headers });

    const normalized = normalizeApiError(error);

    expect(normalized).toEqual({
      status: null,
      message: 'No se pudo conectar con el servidor',
      messages: ['No se pudo conectar con el servidor'],
      isNetworkError: true,
      isTimeout: false,
      isAborted: false,
    });
  });

  it('normaliza timeouts de Axios (ECONNABORTED / ETIMEDOUT)', () => {
    const headers = new AxiosHeaders();
    const error = new AxiosError(
      'timeout of 15000ms exceeded',
      'ECONNABORTED',
      {
        headers,
      },
    );

    const normalized = normalizeApiError(error);

    expect(normalized).toEqual({
      status: null,
      message: 'La solicitud excedió el tiempo de espera',
      messages: ['La solicitud excedió el tiempo de espera'],
      isNetworkError: true,
      isTimeout: true,
      isAborted: false,
    });
  });

  it('normaliza cancelaciones de AbortController y Axios CanceledError', () => {
    const canceled = new CanceledError('canceled');
    const abortErr = new DOMException('Aborted', 'AbortError');

    expect(normalizeApiError(canceled)).toEqual({
      status: null,
      message: 'Solicitud cancelada',
      messages: [],
      isNetworkError: false,
      isTimeout: false,
      isAborted: true,
    });

    expect(normalizeApiError(abortErr)).toEqual({
      status: null,
      message: 'Solicitud cancelada',
      messages: [],
      isNetworkError: false,
      isTimeout: false,
      isAborted: true,
    });
  });

  it('es idempotente si recibe un ApiError ya normalizado', () => {
    const existing: ApiError = {
      status: 403,
      message: 'Origen no permitido',
      messages: ['Origen no permitido'],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    };

    expect(normalizeApiError(existing)).toBe(existing);
  });

  it('normaliza errores desconocidos no Axios', () => {
    expect(normalizeApiError(new Error('Fallo interno'))).toEqual({
      status: null,
      message: 'Ocurrió un error inesperado',
      messages: [],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    });
  });

  it('preserva mensaje y marca isTimeout correctamente al normalizar SessionLockError', () => {
    const unavailable = new SessionLockError('LOCK_UNAVAILABLE');
    const timeout = new SessionLockError('LOCK_TIMEOUT');

    expect(normalizeApiError(unavailable)).toEqual({
      status: null,
      message: unavailable.message,
      messages: [unavailable.message],
      isNetworkError: false,
      isTimeout: false,
      isAborted: false,
    });

    expect(normalizeApiError(timeout)).toEqual({
      status: null,
      message: timeout.message,
      messages: [timeout.message],
      isNetworkError: false,
      isTimeout: true,
      isAborted: false,
    });
  });

  describe('Retry-After en respuestas 429', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('extrae retryAfterSeconds como entero positivo cuando Retry-After es numérico', () => {
      const error = makeAxiosResponseError(
        429,
        { statusCode: 429, message: 'Demasiadas solicitudes' },
        { 'Retry-After': '45' },
      );

      expect(normalizeApiError(error)).toEqual({
        status: 429,
        message: 'Demasiadas solicitudes',
        messages: ['Demasiadas solicitudes'],
        isNetworkError: false,
        isTimeout: false,
        isAborted: false,
        retryAfterSeconds: 45,
      });
    });

    it('calcula retryAfterSeconds redondeado hacia arriba cuando Retry-After es una fecha HTTP futura', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-06T12:00:00.000Z'));

      const error = makeAxiosResponseError(
        429,
        { statusCode: 429, message: 'Demasiadas solicitudes' },
        { 'retry-after': 'Sun, 06 Dec 2026 12:00:12 GMT' },
      );

      expect(normalizeApiError(error).retryAfterSeconds).toBe(12);
    });

    it('degrada retryAfterSeconds a null si falta la cabecera o no es interpretable', () => {
      const missingHeader = makeAxiosResponseError(429, {
        statusCode: 429,
        message: 'Demasiadas solicitudes',
      });
      const invalidHeader = makeAxiosResponseError(
        429,
        { statusCode: 429, message: 'Demasiadas solicitudes' },
        { 'retry-after': '0' },
      );

      expect(normalizeApiError(missingHeader).retryAfterSeconds).toBeNull();
      expect(normalizeApiError(invalidHeader).retryAfterSeconds).toBeNull();
    });
  });
});
