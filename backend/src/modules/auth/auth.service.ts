import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { Role } from '../../database/entities/enums.js';
import { RefreshToken } from '../../database/entities/refresh-token.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { LoginDto } from './dto/login.dto.js';
import { SessionResponseDto } from './dto/session-response.dto.js';
import { SessionService } from './session.service.js';
import { TokenService } from './token.service.js';

const DUMMY_BCRYPT_HASH =
  '$2b$12$6YtHguUxoubGtO6jk2yuBOqQRZqF15g94KynUlbTQLf5VXl/5TFfK';

const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 días

export type LoginResult = {
  session: SessionResponseDto;
  rawRefreshToken: string | null;
};

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepository: Repository<RefreshToken>,
    private readonly sessionService: SessionService,
    private readonly tokenService: TokenService,
    private readonly auditService: AuditService,
  ) {}

  async login(
    dto: LoginDto,
    ipAddress: string | null = null,
    userAgent: string | null = null,
  ): Promise<LoginResult> {
    const normalizedEmail = dto.email;
    const password = dto.password;
    const emailHash = createHash('sha256')
      .update(normalizedEmail)
      .digest('hex');

    // 1. Límite técnico de bcrypt: máx 72 bytes UTF-8 antes de cualquier cómputo
    if (Buffer.byteLength(password, 'utf8') > 72) {
      await this.auditService.record({
        action: 'auth.login_failed',
        entityType: 'User',
        entityId: null,
        userId: null,
        actorUserId: null,
        organizationId: null,
        metadata: {
          reason: 'invalid_credentials',
          emailHash,
        },
        ipAddress,
        userAgent,
      });

      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Credenciales inválidas',
      });
    }

    // 2. Buscar usuario por email normalizado con passwordHash explícito y sin soft-deleted
    const user = await this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email: normalizedEmail })
      .andWhere('user.deletedAt IS NULL')
      .getOne();

    // 3. Anti-enumeración: si no existe el usuario, ejecutar hash ficticio con coste 12
    if (!user) {
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH);

      await this.auditService.record({
        action: 'auth.login_failed',
        entityType: 'User',
        entityId: null,
        userId: null,
        actorUserId: null,
        organizationId: null,
        metadata: {
          reason: 'invalid_credentials',
          emailHash,
        },
        ipAddress,
        userAgent,
      });

      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Credenciales inválidas',
      });
    }

    // 4. Comparar contraseña real
    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);

    // 5. Usuario inactivo o contraseña errónea
    if (!isPasswordValid || !user.isActive) {
      await this.auditService.record({
        action: 'auth.login_failed',
        entityType: 'User',
        entityId: user.id,
        userId: user.id,
        actorUserId: null,
        organizationId: null,
        metadata: {
          reason: 'invalid_credentials',
          emailHash,
        },
        ipAddress,
        userAgent,
      });

      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Credenciales inválidas',
      });
    }

    // 6. Caso PLATFORM_ADMIN: flujo independiente sin requerir organizaciones
    if (user.platformRole === Role.PLATFORM_ADMIN) {
      const rawRefreshToken = randomBytes(32).toString('base64url');
      const tokenHash = createHash('sha256')
        .update(rawRefreshToken)
        .digest('hex');
      const familyId = randomUUID();
      const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

      const refreshToken = this.refreshTokenRepository.create({
        userId: user.id,
        familyId,
        tokenHash,
        organizationId: null,
        expiresAt,
        revokedAt: null,
      });
      await this.refreshTokenRepository.save(refreshToken);

      const accessToken = this.tokenService.generateAccessToken({
        userId: user.id,
        orgId: null,
        mspId: null,
        role: null,
        platformRole: Role.PLATFORM_ADMIN,
        sessionVersion: user.sessionVersion,
      });
      const expiresIn = this.tokenService.getTtlSeconds();

      await this.auditService.record({
        action: 'auth.login_succeeded',
        entityType: 'User',
        entityId: user.id,
        userId: user.id,
        actorUserId: user.id,
        organizationId: null,
        metadata: {
          platform: true,
        },
        ipAddress,
        userAgent,
      });

      return {
        rawRefreshToken,
        session: {
          accessToken,
          expiresIn,
          tokenType: 'Bearer',
          requiresOrganizationSelection: false,
          user: {
            id: user.id,
            email: user.email,
            fullName: user.fullName,
            platformRole: Role.PLATFORM_ADMIN,
          },
          activeOrganization: null,
          organizations: [],
        },
      };
    }

    // 7. Usuario normal: calcular organizaciones seleccionables
    const organizations =
      await this.sessionService.getSelectableOrganizations(user);

    // Si no tiene organizaciones seleccionables -> 401 genérico sin crear sesión
    if (organizations.length === 0) {
      await this.auditService.record({
        action: 'auth.login_failed',
        entityType: 'User',
        entityId: user.id,
        userId: user.id,
        actorUserId: null,
        organizationId: null,
        metadata: {
          reason: 'no_selectable_organizations',
          emailHash,
        },
        ipAddress,
        userAgent,
      });

      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Credenciales inválidas',
      });
    }

    // Si tiene 1 o más organizaciones -> crear familia pendiente
    const rawRefreshToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256')
      .update(rawRefreshToken)
      .digest('hex');
    const familyId = randomUUID();
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

    const refreshToken = this.refreshTokenRepository.create({
      userId: user.id,
      familyId,
      tokenHash,
      organizationId: null,
      expiresAt,
      revokedAt: null,
    });
    await this.refreshTokenRepository.save(refreshToken);

    await this.auditService.record({
      action: 'auth.login_succeeded',
      entityType: 'User',
      entityId: user.id,
      userId: user.id,
      actorUserId: user.id,
      organizationId: null,
      metadata: {
        platform: false,
      },
      ipAddress,
      userAgent,
    });

    return {
      rawRefreshToken,
      session: {
        accessToken: null,
        expiresIn: null,
        tokenType: null,
        requiresOrganizationSelection: true,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          platformRole: null,
        },
        activeOrganization: null,
        organizations,
      },
    };
  }
}
