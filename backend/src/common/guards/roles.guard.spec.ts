import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '../../database/entities/enums.js';
import { PLATFORM_ROLES_KEY } from '../decorators/platform-roles.decorator.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import type { AuthContext } from '../types/auth-context.js';
import { RolesGuard } from './roles.guard.js';

type TestRequest = {
  user?: AuthContext;
  authContext?: AuthContext;
};

type Metadata = {
  isPublic?: boolean;
  roles?: Role[];
  platformRoles?: Role[];
};

function createContext(request: TestRequest): ExecutionContext {
  const handler = (): void => undefined;
  class TestController {}

  return {
    getHandler: () => handler,
    getClass: () => TestController,
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

function createAuthContext(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    userId: 'user-1',
    sessionId: null,
    familyId: null,
    orgId: 'org-1',
    mspId: 'msp-1',
    role: Role.CLIENT_USER,
    platformRole: null,
    sessionVersion: 1,
    ...overrides,
  };
}

function captureError(fn: () => boolean): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba una excepción y no se lanzó ninguna');
}

function expectAccessDenied(error: unknown): void {
  expect(error).toBeInstanceOf(ForbiddenException);
  expect((error as ForbiddenException).getResponse()).toEqual({
    statusCode: 403,
    message: 'Acceso denegado',
  });
}

describe('RolesGuard', () => {
  let getAllAndOverrideMock: ReturnType<typeof vi.fn>;
  let guard: RolesGuard;

  function setMetadata(metadata: Metadata): void {
    getAllAndOverrideMock.mockImplementation((key: string) => {
      if (key === IS_PUBLIC_KEY) {
        return metadata.isPublic ?? false;
      }
      if (key === ROLES_KEY) {
        return metadata.roles;
      }
      if (key === PLATFORM_ROLES_KEY) {
        return metadata.platformRoles;
      }
      return undefined;
    });
  }

  beforeEach(() => {
    getAllAndOverrideMock = vi.fn();
    const reflector = {
      getAllAndOverride: getAllAndOverrideMock,
    } as unknown as Reflector;
    guard = new RolesGuard(reflector);
  });

  describe('rutas públicas y sin metadata', () => {
    it('permite una ruta @Public()', () => {
      setMetadata({ isPublic: true, roles: [Role.MSP_ADMIN] });

      expect(guard.canActivate(createContext({}))).toBe(true);
    });

    it('permite una ruta sin metadata de roles', () => {
      setMetadata({});

      expect(guard.canActivate(createContext({}))).toBe(true);
    });

    it('permite una ruta con metadata de roles vacía', () => {
      setMetadata({ roles: [], platformRoles: [] });

      expect(guard.canActivate(createContext({}))).toBe(true);
    });
  });

  describe('@Roles', () => {
    it('rechaza con 403 cuando falta el contexto en la request', () => {
      setMetadata({ roles: [Role.MSP_ADMIN] });

      const error = captureError(() => guard.canActivate(createContext({})));

      expectAccessDenied(error);
    });

    it('permite cuando el rol efectivo está incluido en @Roles', () => {
      setMetadata({ roles: [Role.MSP_ADMIN, Role.MSP_TECHNICIAN] });

      const request: TestRequest = {
        authContext: createAuthContext({ role: Role.MSP_TECHNICIAN }),
      };

      expect(guard.canActivate(createContext(request))).toBe(true);
    });

    it('rechaza con 403 cuando el rol efectivo no está incluido en @Roles', () => {
      setMetadata({ roles: [Role.MSP_ADMIN] });

      const request: TestRequest = {
        authContext: createAuthContext({ role: Role.CLIENT_USER }),
      };

      const error = captureError(() =>
        guard.canActivate(createContext(request)),
      );

      expectAccessDenied(error);
    });

    it('usa el contexto verificado e ignora los claims de request.user', () => {
      setMetadata({ roles: [Role.MSP_ADMIN] });

      const request: TestRequest = {
        user: createAuthContext({ role: Role.CLIENT_USER }),
        authContext: createAuthContext({ role: Role.MSP_ADMIN }),
      };

      expect(guard.canActivate(createContext(request))).toBe(true);
    });

    it('rechaza con 403 cuando solo existe request.user sin authContext verificado', () => {
      setMetadata({ roles: [Role.MSP_ADMIN] });

      const request: TestRequest = {
        user: createAuthContext({ role: Role.MSP_ADMIN }),
      };

      const error = captureError(() =>
        guard.canActivate(createContext(request)),
      );

      expectAccessDenied(error);
    });

    it('rechaza con 403 a un PLATFORM_ADMIN en una ruta exclusiva de tenant', () => {
      setMetadata({ roles: [Role.MSP_ADMIN] });

      const request: TestRequest = {
        authContext: createAuthContext({
          orgId: null,
          mspId: null,
          role: null,
          platformRole: Role.PLATFORM_ADMIN,
        }),
      };

      const error = captureError(() =>
        guard.canActivate(createContext(request)),
      );

      expectAccessDenied(error);
    });
  });

  describe('@PlatformRoles', () => {
    it('permite cuando platformRole está incluido en @PlatformRoles', () => {
      setMetadata({ platformRoles: [Role.PLATFORM_ADMIN] });

      const request: TestRequest = {
        authContext: createAuthContext({
          orgId: null,
          mspId: null,
          role: null,
          platformRole: Role.PLATFORM_ADMIN,
        }),
      };

      expect(guard.canActivate(createContext(request))).toBe(true);
    });

    it('rechaza con 403 cuando solo existe request.user sin authContext verificado', () => {
      setMetadata({ platformRoles: [Role.PLATFORM_ADMIN] });

      const request: TestRequest = {
        user: createAuthContext({
          orgId: null,
          mspId: null,
          role: null,
          platformRole: Role.PLATFORM_ADMIN,
        }),
      };

      const error = captureError(() =>
        guard.canActivate(createContext(request)),
      );

      expectAccessDenied(error);
    });

    it('rechaza con 403 a un usuario de tenant en una ruta de plataforma', () => {
      setMetadata({ platformRoles: [Role.PLATFORM_ADMIN] });

      const request: TestRequest = {
        authContext: createAuthContext({
          role: Role.MSP_ADMIN,
          platformRole: null,
        }),
      };

      const error = captureError(() =>
        guard.canActivate(createContext(request)),
      );

      expectAccessDenied(error);
    });
  });

  describe('combinación de @Roles y @PlatformRoles (semántica AND / mutuamente excluyentes)', () => {
    it('rechaza con 403 a un usuario de tenant cuando la ruta exige simultáneamente @Roles y @PlatformRoles', () => {
      setMetadata({
        roles: [Role.MSP_ADMIN],
        platformRoles: [Role.PLATFORM_ADMIN],
      });

      const request: TestRequest = {
        authContext: createAuthContext({
          role: Role.MSP_ADMIN,
          platformRole: null,
        }),
      };

      const error = captureError(() =>
        guard.canActivate(createContext(request)),
      );

      expectAccessDenied(error);
    });

    it('rechaza con 403 a un PLATFORM_ADMIN cuando la ruta exige simultáneamente @Roles y @PlatformRoles', () => {
      setMetadata({
        roles: [Role.MSP_ADMIN],
        platformRoles: [Role.PLATFORM_ADMIN],
      });

      const request: TestRequest = {
        authContext: createAuthContext({
          orgId: null,
          mspId: null,
          role: null,
          platformRole: Role.PLATFORM_ADMIN,
        }),
      };

      const error = captureError(() =>
        guard.canActivate(createContext(request)),
      );

      expectAccessDenied(error);
    });
  });
});
