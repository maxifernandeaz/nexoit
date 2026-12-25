import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '../../database/entities/enums.js';
import {
  SessionService,
  type SessionUserValidation,
} from '../../modules/auth/session.service.js';
import type { AuthContext } from '../types/auth-context.js';
import { TenantContextGuard } from './tenant-context.guard.js';

type TestRequest = {
  user?: AuthContext;
  authContext?: AuthContext;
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

function createUser(
  overrides: Partial<SessionUserValidation> = {},
): SessionUserValidation {
  return {
    id: 'user-1',
    isActive: true,
    sessionVersion: 1,
    deletedAt: null,
    platformRole: null,
    ...overrides,
  };
}

function createClaim(overrides: Partial<AuthContext> = {}): AuthContext {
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

async function captureError(promise: Promise<boolean>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba una excepción y no se lanzó ninguna');
}

function expectSessionInvalid(error: unknown): void {
  expect(error).toBeInstanceOf(UnauthorizedException);
  expect((error as UnauthorizedException).getResponse()).toEqual({
    statusCode: 401,
    message: 'Sesión inválida o expirada',
  });
}

describe('TenantContextGuard', () => {
  let getAllAndOverrideMock: ReturnType<typeof vi.fn>;
  let findUserMock: ReturnType<typeof vi.fn>;
  let resolveMock: ReturnType<typeof vi.fn>;
  let guard: TenantContextGuard;

  beforeEach(() => {
    getAllAndOverrideMock = vi.fn().mockReturnValue(false);
    findUserMock = vi.fn();
    resolveMock = vi.fn();

    const reflector = {
      getAllAndOverride: getAllAndOverrideMock,
    } as unknown as Reflector;
    const sessionService = {
      resolveEffectiveContext: resolveMock,
      findUserForSessionValidation: findUserMock,
    } as unknown as SessionService;

    guard = new TenantContextGuard(reflector, sessionService);
  });

  describe('rutas públicas', () => {
    it('permite una ruta @Public() sin consultar la base de datos', async () => {
      getAllAndOverrideMock.mockReturnValue(true);

      const request: TestRequest = {};

      await expect(guard.canActivate(createContext(request))).resolves.toBe(
        true,
      );
      expect(findUserMock).not.toHaveBeenCalled();
      expect(resolveMock).not.toHaveBeenCalled();
    });
  });

  describe('payload autenticado ausente', () => {
    it('rechaza con 401 cuando falta el contexto del JWT', async () => {
      const error = await captureError(guard.canActivate(createContext({})));

      expectSessionInvalid(error);
      expect(findUserMock).not.toHaveBeenCalled();
    });
  });

  describe('estado del usuario', () => {
    it('rechaza con 401 cuando el ver está desactualizado', async () => {
      findUserMock.mockResolvedValue(createUser({ sessionVersion: 2 }));

      const request: TestRequest = {
        user: createClaim({ sessionVersion: 1 }),
      };

      const error = await captureError(
        guard.canActivate(createContext(request)),
      );

      expectSessionInvalid(error);
      expect(resolveMock).not.toHaveBeenCalled();
    });

    it('rechaza con 401 cuando el usuario está inactivo', async () => {
      findUserMock.mockResolvedValue(createUser({ isActive: false }));

      const error = await captureError(
        guard.canActivate(createContext({ user: createClaim() })),
      );

      expectSessionInvalid(error);
    });

    it('rechaza con 401 cuando el usuario está eliminado lógicamente', async () => {
      findUserMock.mockResolvedValue(createUser({ deletedAt: new Date() }));

      const error = await captureError(
        guard.canActivate(createContext({ user: createClaim() })),
      );

      expectSessionInvalid(error);
    });

    it('rechaza con 401 cuando el usuario no existe', async () => {
      findUserMock.mockResolvedValue(null);

      const error = await captureError(
        guard.canActivate(createContext({ user: createClaim() })),
      );

      expectSessionInvalid(error);
    });
  });

  describe('usuario de tenant', () => {
    it('rechaza con 401 cuando el rol del claim difiere del rol efectivo', async () => {
      findUserMock.mockResolvedValue(createUser());
      resolveMock.mockResolvedValue({
        orgId: 'org-1',
        mspId: 'msp-1',
        role: Role.CLIENT_ADMIN,
      });

      const request: TestRequest = {
        user: createClaim({ role: Role.CLIENT_USER }),
      };

      const error = await captureError(
        guard.canActivate(createContext(request)),
      );

      expectSessionInvalid(error);
      expect(resolveMock).toHaveBeenCalledWith('user-1', 'org-1');
    });

    it('rechaza con 401 cuando el mspId del claim difiere del derivado', async () => {
      findUserMock.mockResolvedValue(createUser());
      resolveMock.mockResolvedValue({
        orgId: 'org-1',
        mspId: 'msp-2',
        role: Role.CLIENT_USER,
      });

      const error = await captureError(
        guard.canActivate(
          createContext({
            user: createClaim({ mspId: 'msp-1', role: Role.CLIENT_USER }),
          }),
        ),
      );

      expectSessionInvalid(error);
    });

    it('rechaza con 401 cuando no existe contexto efectivo (membresía revocada u organización suspendida)', async () => {
      findUserMock.mockResolvedValue(createUser());
      resolveMock.mockResolvedValue(null);

      const error = await captureError(
        guard.canActivate(createContext({ user: createClaim() })),
      );

      expectSessionInvalid(error);
    });

    it('rechaza con 401 cuando el claim no trae orgId', async () => {
      findUserMock.mockResolvedValue(createUser());

      const error = await captureError(
        guard.canActivate(
          createContext({ user: createClaim({ orgId: null }) }),
        ),
      );

      expectSessionInvalid(error);
      expect(resolveMock).not.toHaveBeenCalled();
    });

    it('rechaza con 401 cuando la cuenta pasó a ser PLATFORM_ADMIN', async () => {
      findUserMock.mockResolvedValue(
        createUser({ platformRole: Role.PLATFORM_ADMIN }),
      );

      const error = await captureError(
        guard.canActivate(createContext({ user: createClaim() })),
      );

      expectSessionInvalid(error);
      expect(resolveMock).not.toHaveBeenCalled();
    });

    it('adjunta el contexto canónico de una MSP y retorna true', async () => {
      findUserMock.mockResolvedValue(createUser());
      resolveMock.mockResolvedValue({
        orgId: 'msp-1',
        mspId: 'msp-1',
        role: Role.MSP_ADMIN,
      });

      const originalClaim = createClaim({
        orgId: 'msp-1',
        mspId: 'msp-1',
        role: Role.MSP_ADMIN,
      });
      const request: TestRequest = {
        user: originalClaim,
      };

      await expect(guard.canActivate(createContext(request))).resolves.toBe(
        true,
      );
      expect(findUserMock).toHaveBeenCalledWith('user-1');
      expect(resolveMock).toHaveBeenCalledWith('user-1', 'msp-1');
      expect(request.authContext).toEqual({
        userId: 'user-1',
        sessionId: null,
        familyId: null,
        orgId: 'msp-1',
        mspId: 'msp-1',
        role: Role.MSP_ADMIN,
        platformRole: null,
        sessionVersion: 1,
      });
      // request.user conserva los claims originales autenticados sin sobrescribirse
      expect(request.user).toBe(originalClaim);
    });

    it('adjunta el contexto canónico de una CLIENT con precedencia de la MSP', async () => {
      findUserMock.mockResolvedValue(createUser());
      resolveMock.mockResolvedValue({
        orgId: 'client-1',
        mspId: 'msp-1',
        role: Role.MSP_TECHNICIAN,
      });

      const request: TestRequest = {
        user: createClaim({
          orgId: 'client-1',
          mspId: 'msp-1',
          role: Role.MSP_TECHNICIAN,
        }),
      };

      await expect(guard.canActivate(createContext(request))).resolves.toBe(
        true,
      );
      expect(resolveMock).toHaveBeenCalledWith('user-1', 'client-1');
      expect(request.authContext).toEqual({
        userId: 'user-1',
        sessionId: null,
        familyId: null,
        orgId: 'client-1',
        mspId: 'msp-1',
        role: Role.MSP_TECHNICIAN,
        platformRole: null,
        sessionVersion: 1,
      });
    });

    describe('validación explícita de platformRole en el claim de usuario de tenant', () => {
      it('rechaza con 401 cuando el claim no incluye platformRole (undefined)', async () => {
        findUserMock.mockResolvedValue(createUser());

        const claimWithoutPlatformRole = createClaim();
        delete (claimWithoutPlatformRole as Record<string, unknown>)
          .platformRole;

        const error = await captureError(
          guard.canActivate(createContext({ user: claimWithoutPlatformRole })),
        );

        expectSessionInvalid(error);
        expect(resolveMock).not.toHaveBeenCalled();
      });

      it('rechaza con 401 cuando platformRole es un valor arbitrario o inesperado', async () => {
        findUserMock.mockResolvedValue(createUser());

        const claimWithInvalidRole = createClaim({
          platformRole: 'INVALID_ROLE' as unknown as null,
        });

        const error = await captureError(
          guard.canActivate(createContext({ user: claimWithInvalidRole })),
        );

        expectSessionInvalid(error);
        expect(resolveMock).not.toHaveBeenCalled();
      });

      it('rechaza con 401 cuando platformRole contiene un rol de organización en lugar de null', async () => {
        findUserMock.mockResolvedValue(createUser());

        const claimWithOrgRole = createClaim({
          platformRole: Role.CLIENT_USER as unknown as null,
        });

        const error = await captureError(
          guard.canActivate(createContext({ user: claimWithOrgRole })),
        );

        expectSessionInvalid(error);
        expect(resolveMock).not.toHaveBeenCalled();
      });

      it('rechaza con 401 cuando platformRole contiene un valor booleano o numérico', async () => {
        findUserMock.mockResolvedValue(createUser());

        const claimWithBoolean = createClaim({
          platformRole: false as unknown as null,
        });

        const error = await captureError(
          guard.canActivate(createContext({ user: claimWithBoolean })),
        );

        expectSessionInvalid(error);
        expect(resolveMock).not.toHaveBeenCalled();
      });
    });
  });

  describe('PLATFORM_ADMIN', () => {
    it('permite un PLATFORM_ADMIN válido y adjunta el contexto de plataforma', async () => {
      findUserMock.mockResolvedValue(
        createUser({ platformRole: Role.PLATFORM_ADMIN }),
      );

      const request: TestRequest = {
        user: createClaim({
          orgId: null,
          mspId: null,
          role: null,
          platformRole: Role.PLATFORM_ADMIN,
        }),
      };

      await expect(guard.canActivate(createContext(request))).resolves.toBe(
        true,
      );
      expect(resolveMock).not.toHaveBeenCalled();
      expect(request.authContext).toEqual({
        userId: 'user-1',
        sessionId: null,
        familyId: null,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
        sessionVersion: 1,
      });
    });

    it('rechaza con 401 cuando el claim dice PLATFORM_ADMIN pero la base de datos ya no lo es', async () => {
      findUserMock.mockResolvedValue(createUser({ platformRole: null }));

      const error = await captureError(
        guard.canActivate(
          createContext({
            user: createClaim({
              orgId: null,
              mspId: null,
              role: null,
              platformRole: Role.PLATFORM_ADMIN,
            }),
          }),
        ),
      );

      expectSessionInvalid(error);
      expect(resolveMock).not.toHaveBeenCalled();
    });

    it('rechaza con 401 un claim de plataforma con campos de tenant', async () => {
      findUserMock.mockResolvedValue(
        createUser({ platformRole: Role.PLATFORM_ADMIN }),
      );

      const error = await captureError(
        guard.canActivate(
          createContext({
            user: createClaim({
              orgId: 'org-1',
              mspId: 'msp-1',
              role: Role.MSP_ADMIN,
              platformRole: Role.PLATFORM_ADMIN,
            }),
          }),
        ),
      );

      expectSessionInvalid(error);
    });
  });
});
