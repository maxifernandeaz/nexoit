import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthContext } from '../types/auth-context.js';

export const CurrentAuth = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthContext => {
    const request = ctx.switchToHttp().getRequest<{
      user?: AuthContext;
      authContext?: AuthContext;
    }>();
    return request.authContext ?? (request.user as AuthContext);
  },
);
