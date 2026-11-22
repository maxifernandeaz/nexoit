import { randomUUID } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Role } from '../../database/entities/enums.js';

export type AccessTokenPayload = {
  sub: string;
  orgId: string | null;
  mspId: string | null;
  role: Role | null;
  platformRole: Role | null;
  ver: number;
  jti: string;
  typ: 'access';
  iat: number;
  exp: number;
};

export type CreateAccessTokenParams = {
  userId: string;
  orgId: string | null;
  mspId: string | null;
  role: Role | null;
  platformRole: Role | null;
  sessionVersion: number;
};

export function validateJwtAccessSecret(secret: string | undefined): string {
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error(
      'JWT_ACCESS_SECRET es obligatorio y debe tener al menos 32 bytes UTF-8.',
    );
  }
  return secret;
}

export function validateJwtAccessTtl(ttl: string | undefined): number {
  if (ttl === undefined || ttl.trim() === '') {
    return 900;
  }
  const trimmed = ttl.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(
      'JWT_ACCESS_TTL inválido: debe ser un entero positivo en segundos.',
    );
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (parsed <= 0) {
    throw new Error(
      'JWT_ACCESS_TTL inválido: debe ser un entero positivo en segundos.',
    );
  }
  return parsed;
}

@Injectable()
export class TokenService {
  private readonly secret: string;
  private readonly ttlSeconds: number;

  constructor(
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
  ) {
    this.secret = validateJwtAccessSecret(
      this.configService.get<string>('JWT_ACCESS_SECRET'),
    );
    this.ttlSeconds = validateJwtAccessTtl(
      this.configService.get<string>('JWT_ACCESS_TTL'),
    );
  }

  getSecret(): string {
    return this.secret;
  }

  getTtlSeconds(): number {
    return this.ttlSeconds;
  }

  generateAccessToken(params: CreateAccessTokenParams): string {
    const jti = randomUUID();
    const payload = {
      sub: params.userId,
      orgId: params.orgId,
      mspId: params.mspId,
      role: params.role,
      platformRole: params.platformRole,
      ver: params.sessionVersion,
      jti,
      typ: 'access' as const,
    };

    return this.jwtService.sign(payload, {
      secret: this.secret,
      algorithm: 'HS256',
      expiresIn: this.ttlSeconds,
    });
  }

  verifyAccessToken(token: string): AccessTokenPayload {
    let decoded: unknown;
    try {
      decoded = this.jwtService.verify(token, {
        secret: this.secret,
        algorithms: ['HS256'],
      });
    } catch {
      throw new UnauthorizedException(
        'Token de acceso inválido o expirado.',
      );
    }

    return this.validatePayload(decoded);
  }

  validatePayload(payload: unknown): AccessTokenPayload {
    if (!payload || typeof payload !== 'object') {
      throw new UnauthorizedException('Token de acceso inválido.');
    }

    const claims = payload as Record<string, unknown>;

    if (claims.typ !== 'access') {
      throw new UnauthorizedException('Tipo de token no permitido.');
    }

    if (typeof claims.sub !== 'string' || claims.sub.trim() === '') {
      throw new UnauthorizedException('Claim sub inválido en el token.');
    }

    if (claims.orgId !== null && typeof claims.orgId !== 'string') {
      throw new UnauthorizedException('Claim orgId inválido en el token.');
    }

    if (claims.mspId !== null && typeof claims.mspId !== 'string') {
      throw new UnauthorizedException('Claim mspId inválido en el token.');
    }

    if (
      claims.role !== null &&
      (!Object.values(Role).includes(claims.role as Role) ||
        claims.role === Role.PLATFORM_ADMIN)
    ) {
      throw new UnauthorizedException('Claim role inválido en el token.');
    }

    if (
      claims.platformRole !== null &&
      claims.platformRole !== Role.PLATFORM_ADMIN
    ) {
      throw new UnauthorizedException(
        'Claim platformRole inválido en el token.',
      );
    }

    if (
      typeof claims.ver !== 'number' ||
      !Number.isInteger(claims.ver) ||
      claims.ver < 0 ||
      claims.ver > 2147483647
    ) {
      throw new UnauthorizedException('Claim ver inválido en el token.');
    }

    if (typeof claims.jti !== 'string' || claims.jti.trim() === '') {
      throw new UnauthorizedException('Claim jti inválido en el token.');
    }

    if (
      typeof claims.iat !== 'number' ||
      !Number.isInteger(claims.iat) ||
      claims.iat <= 0
    ) {
      throw new UnauthorizedException('Claim iat inválido en el token.');
    }

    if (
      typeof claims.exp !== 'number' ||
      !Number.isInteger(claims.exp) ||
      claims.exp <= 0
    ) {
      throw new UnauthorizedException('Claim exp inválido en el token.');
    }

    return claims as AccessTokenPayload;
  }
}
