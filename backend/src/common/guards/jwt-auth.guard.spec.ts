import { describe, expect, it, vi } from 'vitest';
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from './jwt-auth.guard.js';

describe('JwtAuthGuard', () => {
  it('debe permitir el acceso si la ruta está marcada con @Public()', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(true),
    } as unknown as Reflector;

    const guard = new JwtAuthGuard(reflector);

    const context = {
      getHandler: vi.fn(),
      getClass: vi.fn(),
    } as unknown as ExecutionContext;

    const result = guard.canActivate(context);
    expect(result).toBe(true);
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith('isPublic', [
      context.getHandler(),
      context.getClass(),
    ]);
  });

  it('debe delegar a super.canActivate si la ruta no es @Public()', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(false),
    } as unknown as Reflector;

    const guard = new JwtAuthGuard(reflector);

    const context = {
      getHandler: vi.fn(),
      getClass: vi.fn(),
      switchToHttp: () => ({
        getRequest: () => ({
          headers: {},
        }),
      }),
    } as unknown as ExecutionContext;

    // En AuthGuard('jwt'), si no es public invoca passport authenticate
    // mockeamos el super.canActivate para verificar delegación
    const superCanActivateSpy = vi
      .spyOn(
        Object.getPrototypeOf(Object.getPrototypeOf(guard)),
        'canActivate',
      )
      .mockReturnValue(true);

    const result = guard.canActivate(context);
    expect(result).toBe(true);
    expect(superCanActivateSpy).toHaveBeenCalledWith(context);
    superCanActivateSpy.mockRestore();
  });

  describe('handleRequest', () => {
    const reflector = {
      getAllAndOverride: vi.fn(),
    } as unknown as Reflector;
    const guard = new JwtAuthGuard(reflector);

    it('debe retornar el usuario si está presente y no hay error', () => {
      const user = { userId: '123' };
      expect(guard.handleRequest(null, user)).toBe(user);
    });

    it('debe lanzar UnauthorizedException si no hay usuario', () => {
      expect(() => guard.handleRequest(null, null)).toThrow(
        UnauthorizedException,
      );
    });

    it('debe lanzar UnauthorizedException si hay un error', () => {
      expect(() =>
        guard.handleRequest(new Error('JWT expired'), null),
      ).toThrow(UnauthorizedException);
    });

    it('debe propagar UnauthorizedException si ya es de ese tipo', () => {
      const customErr = new UnauthorizedException('Custom error message');
      expect(() => guard.handleRequest(customErr, null)).toThrow(customErr);
    });
  });
});
