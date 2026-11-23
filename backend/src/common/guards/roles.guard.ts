import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../database/entities/enums.js';
import { PLATFORM_ROLES_KEY } from '../decorators/platform-roles.decorator.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import type { AuthContext } from '../types/auth-context.js';

type AuthenticatedRequest = {
  authContext?: AuthContext;
};

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredPlatformRoles = this.reflector.getAllAndOverride<Role[]>(
      PLATFORM_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    const roles = Array.isArray(requiredRoles) ? requiredRoles : [];
    const platformRoles = Array.isArray(requiredPlatformRoles)
      ? requiredPlatformRoles
      : [];

    if (roles.length === 0 && platformRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authContext = request.authContext;

    if (!authContext) {
      throw this.accessDenied();
    }

    // @Roles y @PlatformRoles representan ámbitos de autorización mutuamente excluyentes
    // (contexto de tenant vs contexto de plataforma). La semántica conjuntiva (AND) exige
    // satisfacer ambas condiciones si ambas están presentes, lo que ningún contexto puede cumplir.
    if (
      roles.length > 0 &&
      (authContext.role === null || !roles.includes(authContext.role))
    ) {
      throw this.accessDenied();
    }

    if (
      platformRoles.length > 0 &&
      (authContext.platformRole === null ||
        !platformRoles.includes(authContext.platformRole))
    ) {
      throw this.accessDenied();
    }

    return true;
  }

  private accessDenied(): ForbiddenException {
    return new ForbiddenException({
      statusCode: 403,
      message: 'Acceso denegado',
    });
  }
}
