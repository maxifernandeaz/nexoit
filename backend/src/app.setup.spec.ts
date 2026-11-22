import { describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import {
  configureApp,
  parseCorsOrigins,
  parseTrustProxy,
} from './app.setup.js';

describe('app.setup', () => {
  describe('parseTrustProxy', () => {
    it('debe devolver false para undefined o cadena vacía', () => {
      expect(parseTrustProxy(undefined)).toBe(false);
      expect(parseTrustProxy('')).toBe(false);
      expect(parseTrustProxy('   ')).toBe(false);
    });

    it('debe devolver false para "0" o "false"', () => {
      expect(parseTrustProxy('0')).toBe(false);
      expect(parseTrustProxy('false')).toBe(false);
      expect(parseTrustProxy('FALSE')).toBe(false);
    });

    it('debe devolver true para "true"', () => {
      expect(parseTrustProxy('true')).toBe(true);
      expect(parseTrustProxy('TRUE')).toBe(true);
    });

    it('debe parsear enteros positivos correctamente', () => {
      expect(parseTrustProxy('1')).toBe(1);
      expect(parseTrustProxy('2')).toBe(2);
      expect(parseTrustProxy('10')).toBe(10);
    });

    it('debe lanzar error ante valores no numéricos ni booleanos', () => {
      expect(() => parseTrustProxy('invalido')).toThrowError(
        /TRUST_PROXY inválido/,
      );
      expect(() => parseTrustProxy('-1')).toThrowError(/TRUST_PROXY inválido/);
      expect(() => parseTrustProxy('1.5')).toThrowError(/TRUST_PROXY inválido/);
    });
  });

  describe('parseCorsOrigins', () => {
    it('debe devolver default en desarrollo cuando no se define', () => {
      expect(parseCorsOrigins(undefined, false)).toEqual([
        'http://localhost:5173',
      ]);
      expect(parseCorsOrigins('', false)).toEqual(['http://localhost:5173']);
    });

    it('debe lanzar error en producción si falta CORS_ORIGIN', () => {
      expect(() => parseCorsOrigins(undefined, true)).toThrowError(
        /CORS_ORIGIN es obligatorio en entorno de producción/,
      );
      expect(() => parseCorsOrigins('', true)).toThrowError(
        /CORS_ORIGIN es obligatorio en entorno de producción/,
      );
      expect(() => parseCorsOrigins('   ', true)).toThrowError(
        /CORS_ORIGIN es obligatorio en entorno de producción/,
      );
    });

    it('debe parsear múltiples orígenes separados por coma', () => {
      const result = parseCorsOrigins(
        'http://localhost:5173, http://localhost:4173',
        false,
      );
      expect(result).toEqual([
        'http://localhost:5173',
        'http://localhost:4173',
      ]);
    });

    it('debe rechazar comodines (*) en cualquier origen', () => {
      expect(() => parseCorsOrigins('*', false)).toThrowError(
        /CORS_ORIGIN no permite el uso de comodines/,
      );
      expect(() =>
        parseCorsOrigins('https://*.ejemplo.com', false),
      ).toThrowError(/CORS_ORIGIN no permite el uso de comodines/);
    });
  });

  describe('configureApp', () => {
    it('debe registrar prefijo, pipes, cookie-parser, trust proxy, CORS y swagger', () => {
      vi.spyOn(SwaggerModule, 'createDocument').mockReturnValue({
        openapi: '3.0.0',
        paths: {},
        info: { title: 'Test', version: '1.0' },
      });
      vi.spyOn(SwaggerModule, 'setup').mockImplementation(() => {});

      let corsOptions:
        | {
            origin: (
              origin: string | undefined,
              callback: (err: Error | null, allow?: boolean) => void,
            ) => void;
            credentials: boolean;
            methods: string[];
            allowedHeaders: string[];
            maxAge: number;
          }
        | undefined;

      const mockApp = {
        setGlobalPrefix: vi.fn(),
        useGlobalPipes: vi.fn(),
        use: vi.fn(),
        set: vi.fn(),
        enableCors: vi.fn((opts) => {
          corsOptions = opts;
        }),
        enableShutdownHooks: vi.fn(),
      } as unknown as NestExpressApplication;

      configureApp(mockApp);

      expect(mockApp.setGlobalPrefix).toHaveBeenCalledWith('api');
      expect(mockApp.useGlobalPipes).toHaveBeenCalledTimes(1);
      expect(mockApp.use).toHaveBeenCalledTimes(1);
      expect(mockApp.set).toHaveBeenCalledWith('trust proxy', false);
      expect(mockApp.enableCors).toHaveBeenCalledTimes(1);
      expect(mockApp.enableShutdownHooks).toHaveBeenCalledTimes(1);
      expect(SwaggerModule.createDocument).toHaveBeenCalled();
      expect(SwaggerModule.setup).toHaveBeenCalledWith(
        'api/docs',
        mockApp,
        expect.anything(),
      );

      // Probar callback de CORS
      expect(corsOptions).toBeDefined();
      if (corsOptions) {
        expect(corsOptions.credentials).toBe(true);
        expect(corsOptions.methods).toEqual([
          'GET',
          'POST',
          'PATCH',
          'PUT',
          'DELETE',
          'OPTIONS',
        ]);
        expect(corsOptions.allowedHeaders).toEqual([
          'Content-Type',
          'Authorization',
          'X-CSRF-Protection',
        ]);
        expect(corsOptions.maxAge).toBe(600);

        // Sin origin (curl, etc.) -> permitido
        const cbNoOrigin = vi.fn();
        corsOptions.origin(undefined, cbNoOrigin);
        expect(cbNoOrigin).toHaveBeenCalledWith(null, true);

        // Origen permitido (default localhost:5173 en dev) -> permitido
        const cbAllowed = vi.fn();
        corsOptions.origin('http://localhost:5173', cbAllowed);
        expect(cbAllowed).toHaveBeenCalledWith(null, true);

        // Origen no permitido -> callback(null, false) sin lanzar 500
        const cbForbidden = vi.fn();
        corsOptions.origin('http://malicioso.com', cbForbidden);
        expect(cbForbidden).toHaveBeenCalledWith(null, false);
      }
    });
  });
});
