import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CsrfGuard } from './csrf.guard.js';

const ORIGINAL_CORS_ORIGIN = process.env.CORS_ORIGIN;

function createContext(
  headers: Record<string, string | undefined>,
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers }),
    }),
  } as unknown as ExecutionContext;
}

function captureError(fn: () => void): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba una excepción y no se lanzó ninguna');
}

describe('CsrfGuard', () => {
  let guard: CsrfGuard;

  beforeEach(() => {
    process.env.CORS_ORIGIN = 'http://localhost:5173,https://app.nexoit.com';
    guard = new CsrfGuard();
  });

  afterEach(() => {
    if (ORIGINAL_CORS_ORIGIN === undefined) {
      delete process.env.CORS_ORIGIN;
    } else {
      process.env.CORS_ORIGIN = ORIGINAL_CORS_ORIGIN;
    }
  });

  describe('origen permitido', () => {
    it('permite Origin exacto de la allowlist con la cabecera correcta', () => {
      const context = createContext({
        origin: 'http://localhost:5173',
        'x-csrf-protection': '1',
      });

      expect(guard.canActivate(context)).toBe(true);
    });

    it('permite un Origin permitido con path o barra final', () => {
      expect(
        guard.canActivate(
          createContext({
            origin: 'http://localhost:5173/',
            'x-csrf-protection': '1',
          }),
        ),
      ).toBe(true);

      expect(
        guard.canActivate(
          createContext({
            origin: 'https://app.nexoit.com/dashboard?x=1',
            'x-csrf-protection': '1',
          }),
        ),
      ).toBe(true);
    });

    it('permite peticiones sin Origin ni Referer si la cabecera es correcta', () => {
      const context = createContext({ 'x-csrf-protection': '1' });

      expect(guard.canActivate(context)).toBe(true);
    });

    it('permite un Referer permitido cuando no hay Origin', () => {
      const context = createContext({
        referer: 'https://app.nexoit.com/dashboard',
        'x-csrf-protection': '1',
      });

      expect(guard.canActivate(context)).toBe(true);
    });

    it('permite Origin y Referer permitidos de forma simultánea', () => {
      const context = createContext({
        origin: 'http://localhost:5173',
        referer: 'http://localhost:5173/login',
        'x-csrf-protection': '1',
      });

      expect(guard.canActivate(context)).toBe(true);
    });
  });

  describe('origen no permitido', () => {
    it('rechaza con 403 un Origin que no está en la allowlist', () => {
      const context = createContext({
        origin: 'http://localhost:4000',
        'x-csrf-protection': '1',
      });

      const error = captureError(() => guard.canActivate(context));

      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toEqual({
        statusCode: 403,
        message: 'Origen no permitido',
      });
    });

    it('rechaza con 403 un intento de bypass por prefijo del origen permitido', () => {
      const context = createContext({
        origin: 'http://localhost:5173.evil.com',
        'x-csrf-protection': '1',
      });

      const error = captureError(() => guard.canActivate(context));

      expect(error).toBeInstanceOf(ForbiddenException);
    });

    it('rechaza con 403 un intento de bypass por subdominio', () => {
      const context = createContext({
        origin: 'http://evil.localhost:5173',
        'x-csrf-protection': '1',
      });

      const error = captureError(() => guard.canActivate(context));

      expect(error).toBeInstanceOf(ForbiddenException);
    });

    it('rechaza con 403 un Origin malformado', () => {
      const context = createContext({
        origin: 'no-es-una-url',
        'x-csrf-protection': '1',
      });

      const error = captureError(() => guard.canActivate(context));

      expect(error).toBeInstanceOf(ForbiddenException);
    });

    it('rechaza con 403 un Referer malformado cuando no hay Origin', () => {
      const context = createContext({
        referer: 'no-es-una-url',
        'x-csrf-protection': '1',
      });

      const error = captureError(() => guard.canActivate(context));

      expect(error).toBeInstanceOf(ForbiddenException);
    });

    it('rechaza con 403 un Referer cuyo origen no está permitido', () => {
      const context = createContext({
        referer: 'https://evil.example.com/dashboard',
        'x-csrf-protection': '1',
      });

      const error = captureError(() => guard.canActivate(context));

      expect(error).toBeInstanceOf(ForbiddenException);
    });

    it('rechaza con 403 un Referer no permitido aunque el Origin sea válido', () => {
      const context = createContext({
        origin: 'http://localhost:5173',
        referer: 'https://evil.example.com/dashboard',
        'x-csrf-protection': '1',
      });

      const error = captureError(() => guard.canActivate(context));

      expect(error).toBeInstanceOf(ForbiddenException);
    });
  });

  describe('cabecera custom X-CSRF-Protection', () => {
    it('rechaza con 403 cuando la cabecera está ausente', () => {
      const context = createContext({ origin: 'http://localhost:5173' });

      const error = captureError(() => guard.canActivate(context));

      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toEqual({
        statusCode: 403,
        message: 'Origen no permitido',
      });
    });

    it.each(['0', '', 'true', '2', 'yes'])(
      'rechaza con 403 cuando la cabecera vale "%s"',
      (value) => {
        const context = createContext({
          origin: 'http://localhost:5173',
          'x-csrf-protection': value,
        });

        const error = captureError(() => guard.canActivate(context));

        expect(error).toBeInstanceOf(ForbiddenException);
      },
    );

    it('rechaza con 403 si falta la cabecera aunque no haya Origin', () => {
      const context = createContext({});

      const error = captureError(() => guard.canActivate(context));

      expect(error).toBeInstanceOf(ForbiddenException);
    });
  });

  describe('configuración CORS_ORIGIN', () => {
    it('rechaza con 403 cualquier Origin cuando CORS_ORIGIN no está definida', () => {
      delete process.env.CORS_ORIGIN;

      const context = createContext({
        origin: 'http://localhost:5173',
        'x-csrf-protection': '1',
      });

      const error = captureError(() => guard.canActivate(context));

      expect(error).toBeInstanceOf(ForbiddenException);
    });
  });
});
