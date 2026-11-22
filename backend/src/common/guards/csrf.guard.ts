import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

const CSRF_HEADER_NAME = 'x-csrf-protection';
const CSRF_HEADER_VALUE = '1';

function getAllowedOrigins(): Set<string> {
  const raw = process.env.CORS_ORIGIN;

  if (!raw || raw.trim() === '') {
    return new Set();
  }

  return new Set(
    raw
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
}

function resolveOrigin(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();

    if (request.headers[CSRF_HEADER_NAME] !== CSRF_HEADER_VALUE) {
      this.reject();
    }

    const allowedOrigins = getAllowedOrigins();

    const origin = request.headers.origin;
    if (origin !== undefined) {
      const parsedOrigin = resolveOrigin(origin);
      if (parsedOrigin === null || !allowedOrigins.has(parsedOrigin)) {
        this.reject();
      }
    }

    const referer = request.headers.referer;
    if (referer !== undefined) {
      const parsedReferer = resolveOrigin(referer);
      if (parsedReferer === null || !allowedOrigins.has(parsedReferer)) {
        this.reject();
      }
    }

    return true;
  }

  private reject(): never {
    throw new ForbiddenException({
      statusCode: 403,
      message: 'Origen no permitido',
    });
  }
}
