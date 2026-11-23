import { createHash } from 'node:crypto';
import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  normalizeIp,
  ThrottlerException,
  ThrottlerGuard,
  type ThrottlerLimitDetail,
  type ThrottlerModuleOptions,
  type ThrottlerRequest,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { THROTTLER_LIMIT } from '@nestjs/throttler/dist/throttler.constants.js';

const MAX_EMAIL_LENGTH = 254;

@Injectable()
export class AuthThrottlerGuard extends ThrottlerGuard {
  protected override errorMessage = 'Demasiadas solicitudes';

  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
  ) {
    super(options, storageService, reflector);
    this.errorMessage = 'Demasiadas solicitudes';
  }

  protected override async shouldSkip(
    context: ExecutionContext,
  ): Promise<boolean> {
    if (process.env.THROTTLING_ENABLED === 'false') {
      return true;
    }
    return super.shouldSkip(context);
  }

  protected override async handleRequest(
    requestProps: ThrottlerRequest,
  ): Promise<boolean> {
    const { context, throttler } = requestProps;

    if (throttler.name !== 'default') {
      const handler = context.getHandler?.();
      const classRef = context.getClass?.();
      const hasExplicitThrottle =
        handler || classRef
          ? this.reflector.getAllAndOverride<number | undefined>(
              `${THROTTLER_LIMIT}${throttler.name}`,
              [handler, classRef],
            )
          : undefined;

      if (hasExplicitThrottle === undefined) {
        return true;
      }
    }

    return super.handleRequest(requestProps);
  }

  protected override async getTracker(
    req: Record<string, unknown>,
  ): Promise<string> {
    const rawIp =
      typeof req.ip === 'string' && req.ip.trim().length > 0
        ? req.ip.trim()
        : typeof (req.socket as { remoteAddress?: unknown })?.remoteAddress ===
              'string' &&
            (
              req.socket as { remoteAddress: string }
            ).remoteAddress.trim().length > 0
          ? (req.socket as { remoteAddress: string }).remoteAddress.trim()
          : '127.0.0.1';

    const normalizedIp = normalizeIp(rawIp, this.ipv6SubnetPrefix);

    const method =
      typeof req.method === 'string' ? req.method.toUpperCase() : '';
    const rawUrl =
      typeof req.originalUrl === 'string'
        ? req.originalUrl
        : typeof req.url === 'string'
          ? req.url
          : typeof req.path === 'string'
            ? req.path
            : '';
    const pathname = rawUrl.split('?')[0].replace(/\/+$/, '');

    const isLogin =
      method === 'POST' &&
      (pathname === '/api/auth/login' || pathname === '/auth/login');

    if (!isLogin) {
      return normalizedIp;
    }

    if (
      req.body !== null &&
      typeof req.body === 'object' &&
      !Array.isArray(req.body) &&
      'email' in req.body &&
      typeof (req.body as Record<string, unknown>).email === 'string'
    ) {
      const emailRaw = (
        (req.body as Record<string, unknown>).email as string
      )
        .trim()
        .toLowerCase();

      if (emailRaw.length > 0 && emailRaw.length <= MAX_EMAIL_LENGTH) {
        return `${normalizedIp}|${emailRaw}`;
      }
    }

    return normalizedIp;
  }

  protected override generateKey(
    context: ExecutionContext,
    tracker: string,
    throttlerName: string,
  ): string {
    let targetIdentifier: string;

    const separatorIndex = tracker.indexOf('|');
    if (throttlerName === 'loginEmail') {
      if (separatorIndex !== -1) {
        const extracted = tracker.slice(separatorIndex + 1);
        targetIdentifier = extracted.length > 0 ? extracted : tracker;
      } else {
        targetIdentifier = tracker;
      }
    } else {
      targetIdentifier =
        separatorIndex !== -1 ? tracker.slice(0, separatorIndex) : tracker;
    }

    const className = context.getClass?.()?.name ?? 'Anonymous';
    const handlerName = context.getHandler?.()?.name ?? 'anonymous';
    const prefix = `${className}-${handlerName}-${throttlerName}`;

    return createHash('sha256')
      .update(`${prefix}-${targetIdentifier}`)
      .digest('hex');
  }

  protected override async throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    const { res } = this.getRequestResponse(context);
    const seconds =
      throttlerLimitDetail.timeToBlockExpire > 0
        ? throttlerLimitDetail.timeToBlockExpire
        : throttlerLimitDetail.timeToExpire;
    const retryAfter = Math.max(1, Math.ceil(seconds));
    this.setResponseHeader(res, 'Retry-After', retryAfter);
    throw new ThrottlerException(
      await this.getErrorMessage(context, throttlerLimitDetail),
    );
  }

  protected override async getErrorMessage(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<string> {
    void context;
    void throttlerLimitDetail;
    return 'Demasiadas solicitudes';
  }
}
