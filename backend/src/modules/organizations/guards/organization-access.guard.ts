import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { AuthContext } from '../../../common/types/auth-context.js';
import { Role } from '../../../database/entities/enums.js';
import { ACCESS_DENIED_MESSAGE } from '../organizations.constants.js';

type AuthenticatedRequest = {
  authContext?: AuthContext;
};

@Injectable()
export class OrganizationAccessGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authContext = request.authContext;

    if (!authContext) {
      throw new ForbiddenException({
        statusCode: 403,
        message: ACCESS_DENIED_MESSAGE,
      });
    }

    const isPlatformMode =
      authContext.platformRole === Role.PLATFORM_ADMIN &&
      authContext.orgId === null &&
      authContext.mspId === null &&
      authContext.role === null;

    const isMspMode =
      authContext.platformRole === null &&
      authContext.orgId !== null &&
      authContext.mspId !== null &&
      authContext.orgId === authContext.mspId &&
      authContext.role === Role.MSP_ADMIN;

    if (!isPlatformMode && !isMspMode) {
      throw new ForbiddenException({
        statusCode: 403,
        message: ACCESS_DENIED_MESSAGE,
      });
    }

    return true;
  }
}
