import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionCookieGuard } from './session-cookie.guard.js';

type MockResponse = {
  clearCookie: ReturnType<typeof vi.fn>;
};

function createResponse(): MockResponse {
  return { clearCookie: vi.fn() };
}

function createContext(
  cookies: Record<string, unknown> | undefined,
  response: MockResponse,
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ cookies }),
      getResponse: () => response,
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

describe('SessionCookieGuard', () => {
  let guard: SessionCookieGuard;
  let response: MockResponse;

  beforeEach(() => {
    guard = new SessionCookieGuard();
    response = createResponse();
  });

  it('permite el acceso cuando la cookie nexo_rt existe y no está vacía', () => {
    const context = createContext({ nexo_rt: 'token-opaco' }, response);

    expect(guard.canActivate(context)).toBe(true);
    expect(response.clearCookie).not.toHaveBeenCalled();
  });

  it('rechaza con 401 cuando no existe el objeto de cookies', () => {
    const context = createContext(undefined, response);

    const error = captureError(() => guard.canActivate(context));

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as UnauthorizedException).getResponse()).toEqual({
      statusCode: 401,
      message: 'Sesión inválida o expirada',
    });
    expect(response.clearCookie).toHaveBeenCalledWith(
      'nexo_rt',
      expect.objectContaining({ path: '/api/auth', httpOnly: true }),
    );
  });

  it('rechaza con 401 cuando el objeto de cookies está vacío', () => {
    const context = createContext({}, response);

    const error = captureError(() => guard.canActivate(context));

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(response.clearCookie).toHaveBeenCalledTimes(1);
  });

  it('rechaza con 401 cuando la cookie nexo_rt está vacía', () => {
    const context = createContext({ nexo_rt: '' }, response);

    const error = captureError(() => guard.canActivate(context));

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(response.clearCookie).toHaveBeenCalledTimes(1);
  });

  it('rechaza con 401 cuando la cookie nexo_rt contiene solo espacios', () => {
    const context = createContext({ nexo_rt: '   ' }, response);

    const error = captureError(() => guard.canActivate(context));

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(response.clearCookie).toHaveBeenCalledTimes(1);
  });

  it('rechaza con 401 cuando la cookie nexo_rt no es un string', () => {
    const context = createContext({ nexo_rt: ['token'] }, response);

    const error = captureError(() => guard.canActivate(context));

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(response.clearCookie).toHaveBeenCalledTimes(1);
  });

  it('limpia la cookie con el path correcto ante un 401', () => {
    const context = createContext({}, response);

    captureError(() => guard.canActivate(context));

    expect(response.clearCookie).toHaveBeenCalledWith('nexo_rt', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/auth',
    });
  });
});
