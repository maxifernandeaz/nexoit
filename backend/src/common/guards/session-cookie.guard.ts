import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';

const REFRESH_TOKEN_COOKIE_NAME = 'nexo_rt';

@Injectable()
export class SessionCookieGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const rawToken = request.cookies?.[REFRESH_TOKEN_COOKIE_NAME];

    if (typeof rawToken !== 'string' || rawToken.trim() === '') {
      this.clearSessionCookie(response);
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    return true;
  }

  private clearSessionCookie(response: Response): void {
    response.clearCookie(REFRESH_TOKEN_COOKIE_NAME, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/auth',
    });
  }
}
