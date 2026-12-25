import { ExecutionContext, HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ThrottlerException,
  type ThrottlerLimitDetail,
  type ThrottlerModuleOptions,
  type ThrottlerRequest,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import {
  THROTTLER_LIMIT,
  THROTTLER_SKIP,
} from '@nestjs/throttler/dist/throttler.constants.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthThrottlerGuard } from './auth-throttler.guard.js';

class TestableAuthThrottlerGuard extends AuthThrottlerGuard {
  public override getTracker(req: Record<string, unknown>): Promise<string> {
    return super.getTracker(req);
  }

  public override generateKey(
    context: ExecutionContext,
    tracker: string,
    throttlerName: string,
  ): string {
    return super.generateKey(context, tracker, throttlerName);
  }

  public override throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    return super.throwThrottlingException(context, throttlerLimitDetail);
  }

  public override shouldSkip(context: ExecutionContext): Promise<boolean> {
    return super.shouldSkip(context);
  }

  public override handleRequest(
    requestProps: ThrottlerRequest,
  ): Promise<boolean> {
    return super.handleRequest(requestProps);
  }
}

function createMockExecutionContext(
  className = 'AuthController',
  handlerName = 'login',
  req: Record<string, unknown> = {},
  res: Record<string, unknown> = {},
): ExecutionContext {
  const headers: Record<string, string | number> = {};
  if (typeof res.setHeader !== 'function') {
    res.setHeader = vi.fn((name: string, value: string | number) => {
      headers[name.toLowerCase()] = value;
    });
  }
  if (typeof res.header !== 'function') {
    res.header = res.setHeader;
  }
  res.__headers = headers;

  const handlerFn = function () {};
  Object.defineProperty(handlerFn, 'name', { value: handlerName });
  const classFn = class {};
  Object.defineProperty(classFn, 'name', { value: className });

  return {
    getClass: () => classFn,
    getHandler: () => handlerFn,
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
      getNext: () => vi.fn(),
    }),
  } as unknown as ExecutionContext;
}

describe('AuthThrottlerGuard', () => {
  let guard: TestableAuthThrottlerGuard;
  const mockStorageService: ThrottlerStorage = {
    increment: vi.fn(),
  };
  const mockReflector = new Reflector();
  const mockOptions: ThrottlerModuleOptions = {
    throttlers: [
      { name: 'default', ttl: 60000, limit: 100 },
      { name: 'loginEmail', ttl: 60000, limit: 5 },
      { name: 'loginIp', ttl: 60000, limit: 20 },
      { name: 'refresh', ttl: 60000, limit: 30 },
    ],
  };

  const origThrottlingEnabled = process.env.THROTTLING_ENABLED;

  beforeEach(() => {
    guard = new TestableAuthThrottlerGuard(
      mockOptions,
      mockStorageService,
      mockReflector,
    );
  });

  afterEach(() => {
    if (origThrottlingEnabled !== undefined) {
      process.env.THROTTLING_ENABLED = origThrottlingEnabled;
    } else {
      delete process.env.THROTTLING_ENABLED;
    }
  });

  describe('getTracker: extracción defensiva, normalización y fallbacks', () => {
    it('extrae ip y email normalizado (trim y lowercase) en POST /api/auth/login', async () => {
      const req: Record<string, unknown> = {
        method: 'POST',
        originalUrl: '/api/auth/login',
        ip: '192.168.1.100',
        body: {
          email: '  Usuario.Prueba@Dominio.COM  ',
          password: 'Password123!',
        },
      };

      const tracker = await guard.getTracker(req);
      expect(tracker).toBe('192.168.1.100|usuario.prueba@dominio.com');
    });

    it('extrae correctamente cuando la ruta es /auth/login sin prefijo api', async () => {
      const req: Record<string, unknown> = {
        method: 'POST',
        url: '/auth/login?param=1',
        ip: '10.0.0.5',
        body: {
          email: 'admin@platform.test',
        },
      };

      const tracker = await guard.getTracker(req);
      expect(tracker).toBe('10.0.0.5|admin@platform.test');
    });

    it('normaliza trailing slash en la ruta (POST /api/auth/login/ o /auth/login///) para no evadir tracker', async () => {
      const reqWithSlash: Record<string, unknown> = {
        method: 'POST',
        originalUrl: '/api/auth/login/',
        ip: '192.168.1.100',
        body: {
          email: 'usuario@dominio.com',
        },
      };

      const tracker = await guard.getTracker(reqWithSlash);
      expect(tracker).toBe('192.168.1.100|usuario@dominio.com');

      const reqWithMultipleSlashes: Record<string, unknown> = {
        method: 'POST',
        originalUrl: '/auth/login///',
        ip: '192.168.1.100',
        body: {
          email: 'usuario@dominio.com',
        },
      };

      const tracker2 = await guard.getTracker(reqWithMultipleSlashes);
      expect(tracker2).toBe('192.168.1.100|usuario@dominio.com');
    });

    it('devuelve solo ip ante req.body undefined sin lanzar excepciones', async () => {
      const req: Record<string, unknown> = {
        method: 'POST',
        originalUrl: '/api/auth/login',
        ip: '192.168.1.10',
        body: undefined,
      };

      const tracker = await guard.getTracker(req);
      expect(tracker).toBe('192.168.1.10');
    });

    it('devuelve solo ip ante req.body null', async () => {
      const req: Record<string, unknown> = {
        method: 'POST',
        originalUrl: '/api/auth/login',
        ip: '192.168.1.10',
        body: null,
      };

      const tracker = await guard.getTracker(req);
      expect(tracker).toBe('192.168.1.10');
    });

    it('devuelve solo ip ante req.body que es un Array', async () => {
      const req: Record<string, unknown> = {
        method: 'POST',
        originalUrl: '/api/auth/login',
        ip: '192.168.1.10',
        body: ['email', 'invalido@test.com'],
      };

      const tracker = await guard.getTracker(req);
      expect(tracker).toBe('192.168.1.10');
    });

    it('devuelve solo ip ante req.body que es un primitivo (string, number, boolean)', async () => {
      expect(
        await guard.getTracker({
          method: 'POST',
          originalUrl: '/api/auth/login',
          ip: '1.2.3.4',
          body: 'malformed string body',
        }),
      ).toBe('1.2.3.4');

      expect(
        await guard.getTracker({
          method: 'POST',
          originalUrl: '/api/auth/login',
          ip: '1.2.3.4',
          body: 12345,
        }),
      ).toBe('1.2.3.4');

      expect(
        await guard.getTracker({
          method: 'POST',
          originalUrl: '/api/auth/login',
          ip: '1.2.3.4',
          body: true,
        }),
      ).toBe('1.2.3.4');
    });

    it('devuelve solo ip ante req.body.email no-string (number, boolean, objeto, array, null)', async () => {
      const invalidEmails = [
        12345,
        true,
        { nested: 'email@test.com' },
        ['email@test.com'],
        null,
      ];

      for (const invalidEmail of invalidEmails) {
        const tracker = await guard.getTracker({
          method: 'POST',
          originalUrl: '/api/auth/login',
          ip: '192.168.1.50',
          body: { email: invalidEmail },
        });
        expect(tracker).toBe('192.168.1.50');
      }
    });

    it('devuelve solo ip ante req.body.email vacío o compuesto solo de espacios', async () => {
      expect(
        await guard.getTracker({
          method: 'POST',
          originalUrl: '/api/auth/login',
          ip: '192.168.1.50',
          body: { email: '' },
        }),
      ).toBe('192.168.1.50');

      expect(
        await guard.getTracker({
          method: 'POST',
          originalUrl: '/api/auth/login',
          ip: '192.168.1.50',
          body: { email: '     ' },
        }),
      ).toBe('192.168.1.50');
    });

    it('devuelve solo ip ante req.body.email que excede la longitud máxima (254 caracteres)', async () => {
      const excessivelyLongEmail = 'a'.repeat(250) + '@test.com'; // > 254 chars
      expect(excessivelyLongEmail.length).toBeGreaterThan(254);

      const tracker = await guard.getTracker({
        method: 'POST',
        originalUrl: '/api/auth/login',
        ip: '192.168.1.50',
        body: { email: excessivelyLongEmail },
      });
      expect(tracker).toBe('192.168.1.50');
    });

    it('aplica fallback a socket.remoteAddress o 127.0.0.1 si req.ip está ausente o vacío', async () => {
      const trackerFromSocket = await guard.getTracker({
        method: 'POST',
        originalUrl: '/api/auth/login',
        ip: undefined,
        socket: { remoteAddress: '10.20.30.40' },
        body: { email: 'user@test.com' },
      });
      expect(trackerFromSocket).toBe('10.20.30.40|user@test.com');

      const trackerFallback = await guard.getTracker({
        method: 'POST',
        originalUrl: '/api/auth/login',
        ip: '',
        body: { email: 'user@test.com' },
      });
      expect(trackerFallback).toBe('127.0.0.1|user@test.com');
    });

    it('en rutas distintas a POST /api/auth/login devuelve SIEMPRE solo la IP aunque haya email en el body', async () => {
      const routes = [
        { method: 'GET', originalUrl: '/api/auth/me' },
        { method: 'POST', originalUrl: '/api/auth/refresh' },
        { method: 'POST', originalUrl: '/api/auth/organizations/select' },
        { method: 'POST', originalUrl: '/api/auth/logout' },
        { method: 'GET', originalUrl: '/api/health' },
      ];

      for (const route of routes) {
        const tracker = await guard.getTracker({
          ...route,
          ip: '172.16.0.1',
          body: { email: 'hacker@malicious.com' },
        });
        expect(tracker).toBe('172.16.0.1');
      }
    });
  });

  describe('generateKey: claves independientes y separación de identificadores para los 4 throttlers', () => {
    const context = createMockExecutionContext('AuthController', 'login');

    it('loginEmail: dos peticiones con el mismo email desde IPs diferentes generan la MISMA clave', () => {
      const keyIp1 = guard.generateKey(
        context,
        '192.168.1.1|victima@test.com',
        'loginEmail',
      );
      const keyIp2 = guard.generateKey(
        context,
        '10.0.0.99|victima@test.com',
        'loginEmail',
      );

      expect(keyIp1).toBe(keyIp2);
    });

    it('loginEmail: dos peticiones con emails diferentes desde la misma IP generan claves DISTINTAS (aislamiento)', () => {
      const keyUserA = guard.generateKey(
        context,
        '192.168.1.1|userA@test.com',
        'loginEmail',
      );
      const keyUserB = guard.generateKey(
        context,
        '192.168.1.1|userB@test.com',
        'loginEmail',
      );

      expect(keyUserA).not.toBe(keyUserB);
    });

    it('loginEmail: si no hay email en el tracker, usa la IP como fallback', () => {
      const keyFallback = guard.generateKey(
        context,
        '192.168.1.1',
        'loginEmail',
      );
      expect(typeof keyFallback).toBe('string');
      expect(keyFallback).toHaveLength(64);
    });

    it('loginEmail: maneja correctamente emails con el caracter "|" sin truncar ni colisionar en string vacio', () => {
      const key1 = guard.generateKey(
        context,
        '192.168.1.1|user|special@test.com',
        'loginEmail',
      );
      const key2 = guard.generateKey(
        context,
        '10.0.0.99|user|special@test.com',
        'loginEmail',
      );

      // Misma cuenta con pipe desde IPs distintas debe dar la misma clave
      expect(key1).toBe(key2);

      // Distinto email con pipe debe dar clave diferente
      const keyOther = guard.generateKey(
        context,
        '192.168.1.1|other|special@test.com',
        'loginEmail',
      );
      expect(key1).not.toBe(keyOther);
    });

    it('loginIp: dos peticiones desde la misma IP con emails diferentes generan la MISMA clave', () => {
      const keyEmail1 = guard.generateKey(
        context,
        '192.168.1.1|intento1@test.com',
        'loginIp',
      );
      const keyEmail2 = guard.generateKey(
        context,
        '192.168.1.1|intento2@test.com',
        'loginIp',
      );

      expect(keyEmail1).toBe(keyEmail2);
    });

    it('loginIp: peticiones desde IPs diferentes generan claves DISTINTAS', () => {
      const keyIp1 = guard.generateKey(
        context,
        '192.168.1.1|user@test.com',
        'loginIp',
      );
      const keyIp2 = guard.generateKey(
        context,
        '10.0.0.2|user@test.com',
        'loginIp',
      );

      expect(keyIp1).not.toBe(keyIp2);
    });

    it('refresh: usa únicamente la IP y genera clave independiente', () => {
      const refreshContext = createMockExecutionContext(
        'AuthController',
        'refresh',
      );
      const key1 = guard.generateKey(refreshContext, '192.168.1.1', 'refresh');
      const key2 = guard.generateKey(
        refreshContext,
        '192.168.1.1|ignored@test.com',
        'refresh',
      );

      expect(key1).toBe(key2);
    });

    it('los 4 throttlers generan claves sha256 únicas e independientes para el mismo tracker y contexto', () => {
      const tracker = '192.168.1.1|user@test.com';

      const keyLoginEmail = guard.generateKey(context, tracker, 'loginEmail');
      const keyLoginIp = guard.generateKey(context, tracker, 'loginIp');
      const keyRefresh = guard.generateKey(context, tracker, 'refresh');
      const keyDefault = guard.generateKey(context, tracker, 'default');

      const keysSet = new Set([
        keyLoginEmail,
        keyLoginIp,
        keyRefresh,
        keyDefault,
      ]);

      expect(keysSet.size).toBe(4);
      for (const k of keysSet) {
        expect(k).toHaveLength(64); // sha256 hex string
      }
    });
  });

  describe('throwThrottlingException y contrato HTTP 429', () => {
    it('establece cabecera Retry-After con segundos redondeados (>= 1) usando timeToBlockExpire cuando > 0', async () => {
      const res: Record<string, unknown> = {};
      const context = createMockExecutionContext(
        'AuthController',
        'login',
        {},
        res,
      );

      const throttlerLimitDetail: ThrottlerLimitDetail = {
        limit: 5,
        ttl: 60000,
        key: 'test-key',
        tracker: 'test-tracker',
        totalHits: 6,
        timeToExpire: 45,
        isBlocked: true,
        timeToBlockExpire: 45.2,
      };

      await expect(
        guard.throwThrottlingException(context, throttlerLimitDetail),
      ).rejects.toThrowError(ThrottlerException);

      try {
        await guard.throwThrottlingException(context, throttlerLimitDetail);
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(ThrottlerException);
        const throttlerErr = err as ThrottlerException;
        expect(throttlerErr.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
        expect(throttlerErr.message).toBe('Demasiadas solicitudes');
      }

      const headers = res.__headers as Record<string, string | number>;
      expect(headers['retry-after']).toBe(46); // Math.ceil(45.2)
      expect(Number(headers['retry-after'])).toBeGreaterThanOrEqual(1);
    });

    it('calcula Retry-After usando timeToExpire cuando timeToBlockExpire es 0 y garantiza Retry-After >= 1', async () => {
      const res: Record<string, unknown> = {};
      const context = createMockExecutionContext(
        'AuthController',
        'login',
        {},
        res,
      );

      const throttlerLimitDetail: ThrottlerLimitDetail = {
        limit: 5,
        ttl: 60000,
        key: 'test-key',
        tracker: 'test-tracker',
        totalHits: 6,
        timeToExpire: 25.4,
        isBlocked: true,
        timeToBlockExpire: 0,
      };

      try {
        await guard.throwThrottlingException(context, throttlerLimitDetail);
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(ThrottlerException);
      }

      const headers = res.__headers as Record<string, string | number>;
      expect(headers['retry-after']).toBe(26);
      expect(Number(headers['retry-after'])).toBeGreaterThanOrEqual(1);

      // Caso borde: timeToExpire <= 0 -> garantiza Retry-After: 1
      const resBorder: Record<string, unknown> = {};
      const contextBorder = createMockExecutionContext(
        'AuthController',
        'login',
        {},
        resBorder,
      );

      try {
        await guard.throwThrottlingException(contextBorder, {
          ...throttlerLimitDetail,
          timeToExpire: 0,
          timeToBlockExpire: 0,
        });
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(ThrottlerException);
      }

      const headersBorder = resBorder.__headers as Record<
        string,
        string | number
      >;
      expect(headersBorder['retry-after']).toBe(1);
      expect(Number(headersBorder['retry-after'])).toBeGreaterThanOrEqual(1);
    });
  });

  describe('shouldSkip y THROTTLING_ENABLED', () => {
    it('omite la ejecución cuando THROTTLING_ENABLED=false', async () => {
      process.env.THROTTLING_ENABLED = 'false';
      const context = createMockExecutionContext();

      const shouldSkip = await guard.shouldSkip(context);
      expect(shouldSkip).toBe(true);
    });

    it('no omite la ejecución cuando THROTTLING_ENABLED=true', async () => {
      process.env.THROTTLING_ENABLED = 'true';
      const context = createMockExecutionContext();

      const shouldSkip = await guard.shouldSkip(context);
      expect(shouldSkip).toBe(false);
    });
  });

  describe('Discriminación declarativa de throttlers', () => {
    it('login ejecuta loginEmail y loginIp, y omite default y refresh', async () => {
      const context = createMockExecutionContext('AuthController', 'login', {
        method: 'POST',
        url: '/api/auth/login',
        body: { email: 'user@msp.test' },
        ip: '198.51.100.1',
      });
      const handler = context.getHandler();
      Reflect.defineMetadata(`${THROTTLER_SKIP}default`, true, handler);
      Reflect.defineMetadata(`${THROTTLER_LIMIT}loginEmail`, 5, handler);
      Reflect.defineMetadata(`${THROTTLER_LIMIT}loginIp`, 20, handler);

      const incrementMock = vi.fn().mockResolvedValue({
        totalHits: 1,
        timeToExpire: 60,
        isBlocked: false,
        timeToBlockExpire: 0,
      });
      mockStorageService.increment = incrementMock;

      const result = await guard.canActivate(context);
      expect(result).toBe(true);

      const calledThrottlers = incrementMock.mock.calls.map((call) => call[4]);
      expect(calledThrottlers).toHaveLength(2);
      expect(calledThrottlers).toContain('loginEmail');
      expect(calledThrottlers).toContain('loginIp');
      expect(calledThrottlers).not.toContain('default');
      expect(calledThrottlers).not.toContain('refresh');
    });

    it('refresh ejecuta exclusivamente refresh y omite default, loginEmail y loginIp', async () => {
      const context = createMockExecutionContext('AuthController', 'refresh', {
        method: 'POST',
        url: '/api/auth/refresh',
        ip: '198.51.100.1',
      });
      const handler = context.getHandler();
      Reflect.defineMetadata(`${THROTTLER_SKIP}default`, true, handler);
      Reflect.defineMetadata(`${THROTTLER_LIMIT}refresh`, 30, handler);

      const incrementMock = vi.fn().mockResolvedValue({
        totalHits: 1,
        timeToExpire: 60,
        isBlocked: false,
        timeToBlockExpire: 0,
      });
      mockStorageService.increment = incrementMock;

      const result = await guard.canActivate(context);
      expect(result).toBe(true);

      const calledThrottlers = incrementMock.mock.calls.map((call) => call[4]);
      expect(calledThrottlers).toEqual(['refresh']);
    });

    it('rutas sin decoradores especializados (como HealthController o un handler genérico) ejecutan solo default con límite 100', async () => {
      const context = createMockExecutionContext('HealthController', 'check', {
        method: 'GET',
        url: '/api/health',
        ip: '198.51.100.1',
      });

      const incrementMock = vi.fn().mockResolvedValue({
        totalHits: 1,
        timeToExpire: 60,
        isBlocked: false,
        timeToBlockExpire: 0,
      });
      mockStorageService.increment = incrementMock;

      const result = await guard.canActivate(context);
      expect(result).toBe(true);

      const calledThrottlers = incrementMock.mock.calls.map((call) => call[4]);
      expect(calledThrottlers).toEqual(['default']);
      expect(incrementMock).toHaveBeenCalledWith(
        expect.any(String),
        60000,
        100,
        60000,
        'default',
      );
    });

    it('las demás rutas de auth (me, organizations, select, logout) ejecutan únicamente default', async () => {
      for (const handlerName of ['me', 'organizations', 'select', 'logout']) {
        const context = createMockExecutionContext(
          'AuthController',
          handlerName,
          {
            method: 'GET',
            url: `/api/auth/${handlerName}`,
            ip: '198.51.100.1',
          },
        );

        const incrementMock = vi.fn().mockResolvedValue({
          totalHits: 1,
          timeToExpire: 60,
          isBlocked: false,
          timeToBlockExpire: 0,
        });
        mockStorageService.increment = incrementMock;

        const result = await guard.canActivate(context);
        expect(result).toBe(true);

        const calledThrottlers = incrementMock.mock.calls.map(
          (call) => call[4],
        );
        expect(calledThrottlers).toEqual(['default']);
      }
    });

    it('handleRequest omite throttlers especializados cuando no hay metadata explícita', async () => {
      const context = createMockExecutionContext(
        'TestController',
        'testMethod',
      );
      const incrementMock = vi.fn().mockResolvedValue({
        totalHits: 1,
        timeToExpire: 60,
        isBlocked: false,
        timeToBlockExpire: 0,
      });
      mockStorageService.increment = incrementMock;

      const requestProps: ThrottlerRequest = {
        context,
        limit: 5,
        ttl: 60000,
        throttler: { name: 'loginEmail', limit: 5, ttl: 60000 },
        blockDuration: 60000,
        getTracker: () => Promise.resolve('127.0.0.1'),
        generateKey: () => 'test-key',
      };

      const result = await guard.handleRequest(requestProps);
      expect(result).toBe(true);
      expect(incrementMock).not.toHaveBeenCalled();
    });

    it('lanza ThrottlerException cuando el throttler activo alcanza isBlocked: true', async () => {
      const context = createMockExecutionContext('HealthController', 'check', {
        method: 'GET',
        url: '/api/health',
        ip: '198.51.100.1',
      });

      mockStorageService.increment = vi.fn().mockResolvedValue({
        totalHits: 101,
        timeToExpire: 30,
        isBlocked: true,
        timeToBlockExpire: 30,
      });

      await expect(guard.canActivate(context)).rejects.toThrow(
        ThrottlerException,
      );
    });
  });
});
