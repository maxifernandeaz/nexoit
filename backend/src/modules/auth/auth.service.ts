import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcrypt';
import { DataSource, IsNull, Repository } from 'typeorm';
import { acquireAdvisoryLocks } from '../../common/utils/advisory-lock.util.js';
import { runWithTransactionRetry } from '../../common/utils/transaction-retry.util.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { RefreshToken } from '../../database/entities/refresh-token.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { LoginDto } from './dto/login.dto.js';
import { OrganizationsResponseDto } from './dto/organization-option.dto.js';
import { SelectOrganizationDto } from './dto/select-organization.dto.js';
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

export type RefreshResult = {
  session: SessionResponseDto;
  rawRefreshToken: string;
};

export type SelectOrganizationResult = {
  session: SessionResponseDto;
  rawRefreshToken: string;
};

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepository: Repository<RefreshToken>,
    private readonly dataSource: DataSource,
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

    // 6. Transacción con advisory locks para revalidación de usuario, organizaciones y emisión de sesión
    const result = await runWithTransactionRetry(async () => {
      return await this.dataSource.transaction(async (manager) => {
        await acquireAdvisoryLocks(manager, [`user:${user.id}`]);

        // Revalidar usuario dentro de la transacción tras adquirir los locks
        const txUser = await manager.getRepository(User).findOne({
          where: { id: user.id },
          withDeleted: true,
        });

        if (!txUser || !txUser.isActive || txUser.deletedAt !== null) {
          await this.auditService.record(
            {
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
            },
            manager,
          );

          return { status: 'invalid_credentials' as const };
        }

        // Caso PLATFORM_ADMIN: flujo independiente sin requerir organizaciones
        if (txUser.platformRole === Role.PLATFORM_ADMIN) {
          const rawRefreshToken = randomBytes(32).toString('base64url');
          const tokenHash = createHash('sha256')
            .update(rawRefreshToken)
            .digest('hex');
          const familyId = randomUUID();
          const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

          const refreshToken = manager.getRepository(RefreshToken).create({
            userId: txUser.id,
            familyId,
            tokenHash,
            organizationId: null,
            expiresAt,
            revokedAt: null,
          });
          await manager.getRepository(RefreshToken).save(refreshToken);

          const accessToken = this.tokenService.generateAccessToken({
            userId: txUser.id,
            orgId: null,
            mspId: null,
            role: null,
            platformRole: Role.PLATFORM_ADMIN,
            sessionVersion: txUser.sessionVersion,
          });
          const expiresIn = this.tokenService.getTtlSeconds();

          await this.auditService.record(
            {
              action: 'auth.login_succeeded',
              entityType: 'User',
              entityId: txUser.id,
              userId: txUser.id,
              actorUserId: txUser.id,
              organizationId: null,
              metadata: {
                platform: true,
              },
              ipAddress,
              userAgent,
            },
            manager,
          );

          return {
            status: 'success' as const,
            data: {
              rawRefreshToken,
              session: {
                accessToken,
                expiresIn,
                tokenType: 'Bearer' as const,
                requiresOrganizationSelection: false,
                user: {
                  id: txUser.id,
                  email: txUser.email,
                  fullName: txUser.fullName,
                  platformRole: Role.PLATFORM_ADMIN,
                },
                activeOrganization: null,
                organizations: [],
              },
            },
          };
        }

        // Usuario normal: calcular organizaciones seleccionables dentro de la transacción
        const organizations =
          await this.sessionService.getSelectableOrganizations(txUser, manager);

        // Si no tiene organizaciones seleccionables -> 401 genérico sin crear sesión
        if (organizations.length === 0) {
          await this.auditService.record(
            {
              action: 'auth.login_failed',
              entityType: 'User',
              entityId: txUser.id,
              userId: txUser.id,
              actorUserId: null,
              organizationId: null,
              metadata: {
                reason: 'no_selectable_organizations',
                emailHash,
              },
              ipAddress,
              userAgent,
            },
            manager,
          );

          return { status: 'no_selectable_organizations' as const };
        }

        // Si tiene 1 o más organizaciones -> crear familia pendiente
        const rawRefreshToken = randomBytes(32).toString('base64url');
        const tokenHash = createHash('sha256')
          .update(rawRefreshToken)
          .digest('hex');
        const familyId = randomUUID();
        const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

        const refreshToken = manager.getRepository(RefreshToken).create({
          userId: txUser.id,
          familyId,
          tokenHash,
          organizationId: null,
          expiresAt,
          revokedAt: null,
        });
        await manager.getRepository(RefreshToken).save(refreshToken);

        await this.auditService.record(
          {
            action: 'auth.login_succeeded',
            entityType: 'User',
            entityId: txUser.id,
            userId: txUser.id,
            actorUserId: txUser.id,
            organizationId: null,
            metadata: {
              platform: false,
            },
            ipAddress,
            userAgent,
          },
          manager,
        );

        return {
          status: 'success' as const,
          data: {
            rawRefreshToken,
            session: {
              accessToken: null,
              expiresIn: null,
              tokenType: null,
              requiresOrganizationSelection: true,
              user: {
                id: txUser.id,
                email: txUser.email,
                fullName: txUser.fullName,
                platformRole: null,
              },
              activeOrganization: null,
              organizations,
            },
          },
        };
      });
    });

    if (
      result.status === 'invalid_credentials' ||
      result.status === 'no_selectable_organizations'
    ) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Credenciales inválidas',
      });
    }

    return result.data;
  }

  async refresh(
    rawRefreshToken: string | undefined,
    ipAddress: string | null = null,
    userAgent: string | null = null,
  ): Promise<RefreshResult> {
    if (
      !rawRefreshToken ||
      typeof rawRefreshToken !== 'string' ||
      rawRefreshToken.trim() === ''
    ) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    const tokenHash = createHash('sha256')
      .update(rawRefreshToken)
      .digest('hex');

    const initialToken = await this.refreshTokenRepository.findOne({
      where: { tokenHash },
    });

    if (!initialToken) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    const lockResources = [
      `family:${initialToken.familyId}`,
      `user:${initialToken.userId}`,
    ];

    if (initialToken.organizationId) {
      lockResources.push(`org:${initialToken.organizationId}`);
      const currentOrg = await this.organizationRepository.findOne({
        where: { id: initialToken.organizationId },
        select: { id: true, type: true, mspId: true },
      });
      if (currentOrg?.type === OrganizationType.CLIENT && currentOrg.mspId) {
        lockResources.push(`org:${currentOrg.mspId}`);
      }
    }

    const result = await runWithTransactionRetry(async () => {
      return await this.dataSource.transaction(async (manager) => {
        await acquireAdvisoryLocks(manager, lockResources);

        const token = await manager.getRepository(RefreshToken).findOne({
          where: { id: initialToken.id },
        });

        if (!token) {
          return { status: 'unauthorized' as const };
        }

        const now = new Date();

        // 1. Detección de reúso: si el token ya está revocado
        if (token.revokedAt !== null) {
          await manager.getRepository(RefreshToken).update(
            {
              familyId: token.familyId,
              revokedAt: IsNull(),
            },
            {
              revokedAt: now,
            },
          );

          await this.auditService.record(
            {
              action: 'auth.refresh_reused',
              entityType: 'RefreshToken',
              entityId: token.id,
              actorUserId: token.userId,
              userId: token.userId,
              organizationId: token.organizationId,
              metadata: {
                familyId: token.familyId,
              },
              ipAddress,
              userAgent,
            },
            manager,
          );

          return { status: 'unauthorized' as const };
        }

        // 2. Expiración: si expiresAt <= now
        if (token.expiresAt.getTime() <= now.getTime()) {
          await manager.getRepository(RefreshToken).update(
            {
              familyId: token.familyId,
              revokedAt: IsNull(),
            },
            {
              revokedAt: now,
            },
          );

          return { status: 'unauthorized' as const };
        }

        // 3. Revalidar User activo y no eliminado
        const user = await manager.getRepository(User).findOne({
          where: { id: token.userId },
          withDeleted: true,
        });

        if (!user || !user.isActive || user.deletedAt !== null) {
          await manager.getRepository(RefreshToken).update(
            {
              familyId: token.familyId,
              revokedAt: IsNull(),
            },
            {
              revokedAt: now,
            },
          );

          return { status: 'unauthorized' as const };
        }

        // 4. Rotación válida: generar nuevo refresh token opaco de 32 bytes
        const newRawRefreshToken = randomBytes(32).toString('base64url');
        const newTokenHash = createHash('sha256')
          .update(newRawRefreshToken)
          .digest('hex');
        const newExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);

        // Caso A: PLATFORM_ADMIN
        if (user.platformRole === Role.PLATFORM_ADMIN) {
          const newRefreshToken = manager.getRepository(RefreshToken).create({
            userId: user.id,
            familyId: token.familyId,
            tokenHash: newTokenHash,
            organizationId: null,
            expiresAt: newExpiresAt,
            revokedAt: null,
          });
          await manager.getRepository(RefreshToken).save(newRefreshToken);

          token.revokedAt = now;
          await manager.getRepository(RefreshToken).save(token);

          const accessToken = this.tokenService.generateAccessToken({
            userId: user.id,
            orgId: null,
            mspId: null,
            role: null,
            platformRole: Role.PLATFORM_ADMIN,
            sessionVersion: user.sessionVersion,
          });
          const expiresIn = this.tokenService.getTtlSeconds();

          return {
            status: 'success' as const,
            rawRefreshToken: newRawRefreshToken,
            session: {
              accessToken,
              expiresIn,
              tokenType: 'Bearer' as const,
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

        // Caso B: Sesión pendiente (organizationId === null)
        if (token.organizationId === null) {
          const organizations =
            await this.sessionService.getSelectableOrganizations(user, manager);

          if (organizations.length === 0) {
            await manager.getRepository(RefreshToken).update(
              {
                familyId: token.familyId,
                revokedAt: IsNull(),
              },
              {
                revokedAt: now,
              },
            );
            return { status: 'unauthorized' as const };
          }

          const newRefreshToken = manager.getRepository(RefreshToken).create({
            userId: user.id,
            familyId: token.familyId,
            tokenHash: newTokenHash,
            organizationId: null,
            expiresAt: newExpiresAt,
            revokedAt: null,
          });
          await manager.getRepository(RefreshToken).save(newRefreshToken);

          token.revokedAt = now;
          await manager.getRepository(RefreshToken).save(token);

          return {
            status: 'success' as const,
            rawRefreshToken: newRawRefreshToken,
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

        // Caso C: Sesión con organización activa (organizationId !== null)
        const effectiveContext =
          await this.sessionService.resolveEffectiveContext(
            user.id,
            token.organizationId,
            manager,
          );

        if (!effectiveContext) {
          await manager.getRepository(RefreshToken).update(
            {
              familyId: token.familyId,
              revokedAt: IsNull(),
            },
            {
              revokedAt: now,
            },
          );
          return { status: 'unauthorized' as const };
        }

        const activeOrg = await manager.getRepository(Organization).findOne({
          where: { id: effectiveContext.orgId },
        });

        if (!activeOrg) {
          await manager.getRepository(RefreshToken).update(
            {
              familyId: token.familyId,
              revokedAt: IsNull(),
            },
            {
              revokedAt: now,
            },
          );
          return { status: 'unauthorized' as const };
        }

        const organizations =
          await this.sessionService.getSelectableOrganizations(user, manager);

        const newRefreshToken = manager.getRepository(RefreshToken).create({
          userId: user.id,
          familyId: token.familyId,
          tokenHash: newTokenHash,
          organizationId: token.organizationId,
          expiresAt: newExpiresAt,
          revokedAt: null,
        });
        await manager.getRepository(RefreshToken).save(newRefreshToken);

        token.revokedAt = now;
        await manager.getRepository(RefreshToken).save(token);

        const accessToken = this.tokenService.generateAccessToken({
          userId: user.id,
          orgId: effectiveContext.orgId,
          mspId: effectiveContext.mspId,
          role: effectiveContext.role,
          platformRole: null,
          sessionVersion: user.sessionVersion,
        });
        const expiresIn = this.tokenService.getTtlSeconds();

        return {
          status: 'success' as const,
          rawRefreshToken: newRawRefreshToken,
          session: {
            accessToken,
            expiresIn,
            tokenType: 'Bearer' as const,
            requiresOrganizationSelection: false,
            user: {
              id: user.id,
              email: user.email,
              fullName: user.fullName,
              platformRole: null,
            },
            activeOrganization: {
              id: activeOrg.id,
              name: activeOrg.name,
              slug: activeOrg.slug,
              type: activeOrg.type,
              mspId: effectiveContext.mspId,
              role: effectiveContext.role,
            },
            organizations,
          },
        };
      });
    });

    if (result.status === 'unauthorized') {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    return {
      session: result.session,
      rawRefreshToken: result.rawRefreshToken,
    };
  }

  async selectOrganization(
    rawRefreshToken: string | undefined,
    dto: SelectOrganizationDto,
    ipAddress: string | null = null,
    userAgent: string | null = null,
  ): Promise<SelectOrganizationResult> {
    if (
      !rawRefreshToken ||
      typeof rawRefreshToken !== 'string' ||
      rawRefreshToken.trim() === ''
    ) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    const tokenHash = createHash('sha256')
      .update(rawRefreshToken)
      .digest('hex');

    const initialToken = await this.refreshTokenRepository.findOne({
      where: { tokenHash },
    });

    if (!initialToken) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    const lockResources = [
      `family:${initialToken.familyId}`,
      `user:${initialToken.userId}`,
      `org:${dto.organizationId}`,
    ];

    const targetOrgInfo = await this.organizationRepository.findOne({
      where: { id: dto.organizationId },
      select: { id: true, type: true, mspId: true },
    });
    if (
      targetOrgInfo?.type === OrganizationType.CLIENT &&
      targetOrgInfo.mspId
    ) {
      lockResources.push(`org:${targetOrgInfo.mspId}`);
    }

    const result = await runWithTransactionRetry(async () => {
      return await this.dataSource.transaction(async (manager) => {
        await acquireAdvisoryLocks(manager, lockResources);

        const token = await manager.getRepository(RefreshToken).findOne({
          where: { id: initialToken.id },
        });

        if (!token) {
          return { status: 'unauthorized' as const };
        }

        const now = new Date();

        // 1. Detección de reúso vs selección concurrente legítima sobre el mismo token pendiente
        if (token.revokedAt !== null) {
          const isConcurrentSelect =
            initialToken.revokedAt === null && token.organizationId === null;

          if (isConcurrentSelect) {
            // Carrera concurrente legítima de selección sobre el mismo token pendiente:
            // una selección previa ya ganó e invalidó este token. Respondemos 401 al
            // perdedor sin revocar toda la familia para preservar el token emitido por el
            // ganador (Spec 03 líneas 449 y 720).
            return { status: 'unauthorized' as const };
          }

          await manager.getRepository(RefreshToken).update(
            {
              familyId: token.familyId,
              revokedAt: IsNull(),
            },
            {
              revokedAt: now,
            },
          );

          await this.auditService.record(
            {
              action: 'auth.refresh_reused',
              entityType: 'RefreshToken',
              entityId: token.id,
              actorUserId: token.userId,
              userId: token.userId,
              organizationId: token.organizationId,
              metadata: {
                familyId: token.familyId,
              },
              ipAddress,
              userAgent,
            },
            manager,
          );

          return { status: 'unauthorized' as const };
        }

        // 2. Expiración del token presentado
        if (token.expiresAt.getTime() <= now.getTime()) {
          await manager.getRepository(RefreshToken).update(
            {
              familyId: token.familyId,
              revokedAt: IsNull(),
            },
            {
              revokedAt: now,
            },
          );

          return { status: 'unauthorized' as const };
        }

        // 3. Revalidar User activo y no eliminado
        const user = await manager.getRepository(User).findOne({
          where: { id: token.userId },
          withDeleted: true,
        });

        if (!user || !user.isActive || user.deletedAt !== null) {
          await manager.getRepository(RefreshToken).update(
            {
              familyId: token.familyId,
              revokedAt: IsNull(),
            },
            {
              revokedAt: now,
            },
          );

          return { status: 'unauthorized' as const };
        }

        // 4. PLATFORM_ADMIN no accede a datos de tenant: 404 sin rotar ni revocar
        if (user.platformRole === Role.PLATFORM_ADMIN) {
          await this.auditService.record(
            {
              action: 'auth.cross_tenant_denied',
              entityType: 'Organization',
              entityId: dto.organizationId,
              actorUserId: user.id,
              userId: user.id,
              organizationId: null,
              metadata: {
                attemptedOrganizationId: dto.organizationId,
              },
              ipAddress,
              userAgent,
            },
            manager,
          );

          return { status: 'not_found' as const };
        }

        // 5. Validar acceso al ámbito destino con precedencia de Membership
        const effectiveContext =
          await this.sessionService.resolveEffectiveContext(
            user.id,
            dto.organizationId,
            manager,
          );

        const targetOrg = effectiveContext
          ? await manager.getRepository(Organization).findOne({
              where: { id: dto.organizationId },
              withDeleted: false,
            })
          : null;

        if (
          !effectiveContext ||
          !targetOrg ||
          targetOrg.status !== OrganizationStatus.ACTIVE ||
          targetOrg.deletedAt !== null
        ) {
          await this.auditService.record(
            {
              action: 'auth.cross_tenant_denied',
              entityType: 'Organization',
              entityId: dto.organizationId,
              actorUserId: user.id,
              userId: user.id,
              organizationId: null,
              metadata: {
                attemptedOrganizationId: dto.organizationId,
              },
              ipAddress,
              userAgent,
            },
            manager,
          );

          return { status: 'not_found' as const };
        }

        // 6. Rotación válida: nuevo refresh token en la misma familia y destino
        const newRawRefreshToken = randomBytes(32).toString('base64url');
        const newTokenHash = createHash('sha256')
          .update(newRawRefreshToken)
          .digest('hex');
        const newExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);

        const newRefreshToken = manager.getRepository(RefreshToken).create({
          userId: user.id,
          familyId: token.familyId,
          tokenHash: newTokenHash,
          organizationId: dto.organizationId,
          expiresAt: newExpiresAt,
          revokedAt: null,
        });
        await manager.getRepository(RefreshToken).save(newRefreshToken);

        token.revokedAt = now;
        await manager.getRepository(RefreshToken).save(token);

        const organizations =
          await this.sessionService.getSelectableOrganizations(user, manager);

        const accessToken = this.tokenService.generateAccessToken({
          userId: user.id,
          orgId: effectiveContext.orgId,
          mspId: effectiveContext.mspId,
          role: effectiveContext.role,
          platformRole: null,
          sessionVersion: user.sessionVersion,
        });
        const expiresIn = this.tokenService.getTtlSeconds();

        // 7. Auditoría del cambio de organización en la misma transacción
        await this.auditService.record(
          {
            action: 'auth.organization_selected',
            entityType: 'Organization',
            entityId: targetOrg.id,
            actorUserId: user.id,
            userId: user.id,
            organizationId: targetOrg.id,
            metadata: {
              fromOrganizationId: token.organizationId,
            },
            ipAddress,
            userAgent,
          },
          manager,
        );

        return {
          status: 'success' as const,
          rawRefreshToken: newRawRefreshToken,
          session: {
            accessToken,
            expiresIn,
            tokenType: 'Bearer' as const,
            requiresOrganizationSelection: false,
            user: {
              id: user.id,
              email: user.email,
              fullName: user.fullName,
              platformRole: null,
            },
            activeOrganization: {
              id: targetOrg.id,
              name: targetOrg.name,
              slug: targetOrg.slug,
              type: targetOrg.type,
              mspId: effectiveContext.mspId,
              role: effectiveContext.role,
            },
            organizations,
          },
        };
      });
    });

    if (result.status === 'unauthorized') {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    if (result.status === 'not_found') {
      throw new NotFoundException({
        statusCode: 404,
        message: 'Organización no encontrada',
      });
    }

    return {
      session: result.session,
      rawRefreshToken: result.rawRefreshToken,
    };
  }

  async getMe(
    rawRefreshToken: string | undefined,
  ): Promise<SessionResponseDto> {
    const token = await this.validateSessionToken(rawRefreshToken);

    const user = await this.userRepository.findOne({
      where: { id: token.userId },
      withDeleted: false,
    });

    if (!user || !user.isActive || user.deletedAt !== null) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    // Caso 1: PLATFORM_ADMIN
    if (user.platformRole === Role.PLATFORM_ADMIN) {
      return {
        accessToken: null,
        expiresIn: null,
        tokenType: null,
        requiresOrganizationSelection: false,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          platformRole: Role.PLATFORM_ADMIN,
        },
        activeOrganization: null,
        organizations: [],
      };
    }

    // Caso 2: Sesión pendiente (token.organizationId === null)
    if (token.organizationId === null) {
      const organizations =
        await this.sessionService.getSelectableOrganizations(user);

      if (organizations.length === 0) {
        throw new UnauthorizedException({
          statusCode: 401,
          message: 'Sesión inválida o expirada',
        });
      }

      return {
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
      };
    }

    // Caso 3: Sesión con organización activa (token.organizationId !== null)
    const effectiveContext = await this.sessionService.resolveEffectiveContext(
      user.id,
      token.organizationId,
    );

    if (!effectiveContext) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    const activeOrg = await this.organizationRepository.findOne({
      where: { id: effectiveContext.orgId },
      withDeleted: false,
    });

    if (
      !activeOrg ||
      activeOrg.status !== OrganizationStatus.ACTIVE ||
      activeOrg.deletedAt !== null
    ) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    const organizations =
      await this.sessionService.getSelectableOrganizations(user);

    return {
      accessToken: null,
      expiresIn: null,
      tokenType: null,
      requiresOrganizationSelection: false,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        platformRole: null,
      },
      activeOrganization: {
        id: activeOrg.id,
        name: activeOrg.name,
        slug: activeOrg.slug,
        type: activeOrg.type,
        mspId: effectiveContext.mspId,
        role: effectiveContext.role,
      },
      organizations,
    };
  }

  async getOrganizations(
    rawRefreshToken: string | undefined,
  ): Promise<OrganizationsResponseDto> {
    const token = await this.validateSessionToken(rawRefreshToken);

    const user = await this.userRepository.findOne({
      where: { id: token.userId },
      withDeleted: false,
    });

    if (!user || !user.isActive || user.deletedAt !== null) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    // Caso PLATFORM_ADMIN: { organizations: [] }
    if (user.platformRole === Role.PLATFORM_ADMIN) {
      return { organizations: [] };
    }

    // Si tiene organización activa, revalidar que la sesión activa siga siendo válida
    if (token.organizationId !== null) {
      const effectiveContext =
        await this.sessionService.resolveEffectiveContext(
          user.id,
          token.organizationId,
        );

      if (!effectiveContext) {
        throw new UnauthorizedException({
          statusCode: 401,
          message: 'Sesión inválida o expirada',
        });
      }
    }

    const organizations =
      await this.sessionService.getSelectableOrganizations(user);

    if (organizations.length === 0) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    return { organizations };
  }

  async logout(
    rawRefreshToken: string | undefined,
    ipAddress: string | null = null,
    userAgent: string | null = null,
  ): Promise<void> {
    if (
      !rawRefreshToken ||
      typeof rawRefreshToken !== 'string' ||
      rawRefreshToken.trim() === ''
    ) {
      return;
    }

    const tokenHash = createHash('sha256')
      .update(rawRefreshToken)
      .digest('hex');

    const initialToken = await this.refreshTokenRepository.findOne({
      where: { tokenHash },
    });

    if (!initialToken) {
      return;
    }

    await runWithTransactionRetry(async () => {
      await this.dataSource.transaction(async (manager) => {
        await acquireAdvisoryLocks(manager, [
          `family:${initialToken.familyId}`,
          `user:${initialToken.userId}`,
        ]);

        const token = await manager.getRepository(RefreshToken).findOne({
          where: { id: initialToken.id },
        });

        if (!token) {
          return;
        }

        const now = new Date();

        const result = await manager.getRepository(RefreshToken).update(
          {
            familyId: token.familyId,
            revokedAt: IsNull(),
          },
          {
            revokedAt: now,
          },
        );

        if (!result.affected || result.affected === 0) {
          return;
        }

        await this.auditService.record(
          {
            action: 'auth.logout',
            entityType: 'RefreshToken',
            entityId: token.id,
            actorUserId: token.userId,
            userId: token.userId,
            organizationId: token.organizationId,
            metadata: {
              familyId: token.familyId,
            },
            ipAddress,
            userAgent,
          },
          manager,
        );
      });
    });
  }

  private async validateSessionToken(
    rawRefreshToken: string | undefined,
  ): Promise<RefreshToken> {
    if (
      !rawRefreshToken ||
      typeof rawRefreshToken !== 'string' ||
      rawRefreshToken.trim() === ''
    ) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    const tokenHash = createHash('sha256')
      .update(rawRefreshToken)
      .digest('hex');

    const token = await this.refreshTokenRepository.findOne({
      where: { tokenHash },
    });

    if (!token) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    const now = new Date();

    if (
      token.revokedAt !== null ||
      token.expiresAt.getTime() <= now.getTime()
    ) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sesión inválida o expirada',
      });
    }

    return token;
  }
}
