import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../database/entities/enums.js';
import {
  SessionService,
  type SessionUserValidation,
} from '../../modules/auth/session.service.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import type { AuthContext } from '../types/auth-context.js';

type AuthenticatedRequest = {
  user?: AuthContext;
  authContext?: AuthContext;
};

@Injectable()
export class TenantContextGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessionService: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const claimContext = request.user;

    if (!claimContext) {
      throw this.sessionInvalid();
    }

    const user = await this.sessionService.findUserForSessionValidation(
      claimContext.userId,
    );

    if (!user || !user.isActive || user.deletedAt !== null) {
      throw this.sessionInvalid();
    }

    if (user.sessionVersion !== claimContext.sessionVersion) {
      throw this.sessionInvalid();
    }

    const verifiedContext = await this.buildVerifiedContext(user, claimContext);

    request.authContext = verifiedContext;

    return true;
  }

  private async buildVerifiedContext(
    user: SessionUserValidation,
    claim: AuthContext,
  ): Promise<AuthContext> {
    if (claim.platformRole === Role.PLATFORM_ADMIN) {
      if (user.platformRole !== Role.PLATFORM_ADMIN) {
        throw this.sessionInvalid();
      }

      if (claim.orgId !== null || claim.mspId !== null || claim.role !== null) {
        throw this.sessionInvalid();
      }

      return {
        userId: user.id,
        sessionId: claim.sessionId,
        familyId: claim.familyId,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
        sessionVersion: user.sessionVersion,
      };
    }

    if (claim.platformRole !== null) {
      throw this.sessionInvalid();
    }

    if (user.platformRole !== null) {
      throw this.sessionInvalid();
    }

    if (claim.orgId === null) {
      throw this.sessionInvalid();
    }

    const effectiveContext = await this.sessionService.resolveEffectiveContext(
      user.id,
      claim.orgId,
    );

    if (!effectiveContext) {
      throw this.sessionInvalid();
    }

    if (
      effectiveContext.orgId !== claim.orgId ||
      effectiveContext.mspId !== claim.mspId ||
      effectiveContext.role !== claim.role
    ) {
      throw this.sessionInvalid();
    }

    return {
      userId: user.id,
      sessionId: claim.sessionId,
      familyId: claim.familyId,
      orgId: effectiveContext.orgId,
      mspId: effectiveContext.mspId,
      role: effectiveContext.role,
      platformRole: null,
      sessionVersion: user.sessionVersion,
    };
  }

  private sessionInvalid(): UnauthorizedException {
    return new UnauthorizedException({
      statusCode: 401,
      message: 'Sesión inválida o expirada',
    });
  }
}
