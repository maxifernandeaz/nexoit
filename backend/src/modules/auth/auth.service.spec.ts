import { createHash } from 'node:crypto';
import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import bcrypt from 'bcrypt';
import type { DataSource, Repository } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { RefreshToken } from '../../database/entities/refresh-token.entity.js';
import { User } from '../../database/entities/user.entity.js';
import type { AuditService } from '../audit/audit.service.js';
import { AuthService } from './auth.service.js';
import type { SessionService } from './session.service.js';
import type { TokenService } from './token.service.js';

describe('AuthService', () => {
  let authService: AuthService;
  let userRepoMock: {
    createQueryBuilder: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
  };
  let organizationRepoMock: {
    findOne: ReturnType<typeof vi.fn>;
  };
  let refreshTokenRepoMock: {
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
  };
  let sessionServiceMock: {
    getSelectableOrganizations: ReturnType<typeof vi.fn>;
    resolveEffectiveContext: ReturnType<typeof vi.fn>;
  };
  let tokenServiceMock: {
    generateAccessToken: ReturnType<typeof vi.fn>;
    getTtlSeconds: ReturnType<typeof vi.fn>;
  };
  let auditServiceMock: {
    record: ReturnType<typeof vi.fn>;
  };
  let dataSourceMock: {
    transaction: ReturnType<typeof vi.fn>;
  };
  let defaultManagerMock: {
    query: ReturnType<typeof vi.fn>;
    getRepository: ReturnType<typeof vi.fn>;
  };

  const validPassword = 'SecurePassword123!';
  let validPasswordHash: string;

  beforeEach(async () => {
    validPasswordHash = await bcrypt.hash(validPassword, 10);

    userRepoMock = {
      createQueryBuilder: vi.fn(),
      findOne: vi.fn(),
    };

    organizationRepoMock = {
      findOne: vi.fn(),
    };

    refreshTokenRepoMock = {
      create: vi.fn().mockImplementation((dto: unknown) => ({
        id: 'rt-id',
        ...(typeof dto === 'object' && dto !== null ? dto : {}),
      })),
      save: vi.fn().mockImplementation(async (entity: unknown) => entity),
      findOne: vi.fn(),
    };

    sessionServiceMock = {
      getSelectableOrganizations: vi.fn(),
      resolveEffectiveContext: vi.fn(),
    };

    tokenServiceMock = {
      generateAccessToken: vi.fn().mockReturnValue('mocked.jwt.token'),
      getTtlSeconds: vi.fn().mockReturnValue(900),
    };

    auditServiceMock = {
      record: vi.fn().mockResolvedValue({ id: 'audit-id' }),
    };

    defaultManagerMock = {
      query: vi.fn().mockResolvedValue([]),
      getRepository: vi.fn((entity: unknown) => {
        if (entity === User) return userRepoMock;
        if (entity === Organization) return organizationRepoMock;
        if (entity === RefreshToken) return refreshTokenRepoMock;
        return {
          findOne: vi.fn(),
          save: vi.fn(),
          create: vi.fn(),
          update: vi.fn(),
        };
      }),
    };

    dataSourceMock = {
      transaction: vi
        .fn()
        .mockImplementation(async (cb: (m: unknown) => Promise<unknown>) =>
          cb(defaultManagerMock),
        ),
    };

    authService = new AuthService(
      userRepoMock as unknown as Repository<User>,
      organizationRepoMock as unknown as Repository<Organization>,
      refreshTokenRepoMock as unknown as Repository<RefreshToken>,
      dataSourceMock as unknown as DataSource,
      sessionServiceMock as unknown as SessionService,
      tokenServiceMock as unknown as TokenService,
      auditServiceMock as unknown as AuditService,
    );
  });

  function mockUserQueryBuilder(userToReturn: User | null) {
    userRepoMock.findOne.mockResolvedValue(userToReturn);
    const qb = {
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getOne: vi.fn().mockResolvedValue(userToReturn),
    };
    userRepoMock.createQueryBuilder.mockReturnValue(qb);
    return qb;
  }

  it('rechaza contraseñas mayores a 72 bytes UTF-8 antes de cualquier cómputo de bcrypt', async () => {
    const longPassword = 'a'.repeat(73); // 73 bytes UTF-8
    const email = 'test@example.com';
    const emailHash = createHash('sha256').update(email).digest('hex');

    const compareSpy = vi.spyOn(bcrypt, 'compare');

    await expect(
      authService.login(
        { email, password: longPassword },
        '127.0.0.1',
        'Vitest-Agent',
      ),
    ).rejects.toThrow(UnauthorizedException);

    expect(compareSpy).not.toHaveBeenCalled();
    expect(userRepoMock.createQueryBuilder).not.toHaveBeenCalled();
    expect(auditServiceMock.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'auth.login_failed',
        entityType: 'User',
        entityId: null,
        metadata: {
          reason: 'invalid_credentials',
          emailHash,
        },
      }),
    );
  });

  it('ejecuta comparación bcrypt ficticia con coste 12 y responde 401 si el usuario no existe', async () => {
    mockUserQueryBuilder(null);
    const email = 'nonexistent@example.com';
    const emailHash = createHash('sha256').update(email).digest('hex');
    const compareSpy = vi.spyOn(bcrypt, 'compare');

    await expect(
      authService.login({ email, password: validPassword }, '127.0.0.1'),
    ).rejects.toThrow(UnauthorizedException);

    expect(compareSpy).toHaveBeenCalledWith(
      validPassword,
      '$2b$12$6YtHguUxoubGtO6jk2yuBOqQRZqF15g94KynUlbTQLf5VXl/5TFfK',
    );
    expect(auditServiceMock.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'auth.login_failed',
        entityType: 'User',
        entityId: null,
        metadata: {
          reason: 'invalid_credentials',
          emailHash,
        },
      }),
    );
  });

  it('responde 401 si la contraseña no coincide', async () => {
    const user = {
      id: 'u-1',
      email: 'test@example.com',
      passwordHash: validPasswordHash,
      fullName: 'Test User',
      platformRole: null,
      isActive: true,
      deletedAt: null,
      sessionVersion: 1,
    } as User;

    mockUserQueryBuilder(user);

    await expect(
      authService.login({ email: user.email, password: 'WrongPassword' }),
    ).rejects.toThrow(UnauthorizedException);

    expect(auditServiceMock.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'auth.login_failed',
        entityType: 'User',
        entityId: user.id,
        metadata: expect.objectContaining({
          reason: 'invalid_credentials',
        }),
      }),
    );
  });

  it('responde 401 si el usuario está inactivo (isActive: false)', async () => {
    const user = {
      id: 'u-inactive',
      email: 'inactive@example.com',
      passwordHash: validPasswordHash,
      fullName: 'Inactive User',
      platformRole: null,
      isActive: false,
      deletedAt: null,
      sessionVersion: 1,
    } as User;

    mockUserQueryBuilder(user);

    await expect(
      authService.login({ email: user.email, password: validPassword }),
    ).rejects.toThrow(UnauthorizedException);

    expect(auditServiceMock.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'auth.login_failed',
        entityType: 'User',
        entityId: user.id,
        metadata: expect.objectContaining({
          reason: 'invalid_credentials',
        }),
      }),
    );
  });

  it('autentica exitosamente a un PLATFORM_ADMIN emitiendo access token de plataforma', async () => {
    const adminUser = {
      id: 'admin-1',
      email: 'admin@nexoit.test',
      passwordHash: validPasswordHash,
      fullName: 'Super Admin',
      platformRole: Role.PLATFORM_ADMIN,
      isActive: true,
      deletedAt: null,
      sessionVersion: 3,
    } as User;

    mockUserQueryBuilder(adminUser);

    const result = await authService.login({
      email: adminUser.email,
      password: validPassword,
    });

    expect(result.rawRefreshToken).toBeDefined();
    expect(result.rawRefreshToken?.length).toBe(43);
    expect(refreshTokenRepoMock.save).toHaveBeenCalled();
    expect(tokenServiceMock.generateAccessToken).toHaveBeenCalledWith({
      userId: adminUser.id,
      orgId: null,
      mspId: null,
      role: null,
      platformRole: Role.PLATFORM_ADMIN,
      sessionVersion: 3,
    });

    expect(result.session).toEqual({
      accessToken: 'mocked.jwt.token',
      expiresIn: 900,
      tokenType: 'Bearer',
      requiresOrganizationSelection: false,
      user: {
        id: adminUser.id,
        email: adminUser.email,
        fullName: adminUser.fullName,
        platformRole: Role.PLATFORM_ADMIN,
      },
      activeOrganization: null,
      organizations: [],
    });

    expect(auditServiceMock.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'auth.login_succeeded',
        entityType: 'User',
        entityId: adminUser.id,
        metadata: {
          platform: true,
        },
      }),
      defaultManagerMock,
    );
  });

  it('responde 401 genérico y audita no_selectable_organizations si el usuario normal no tiene organizaciones', async () => {
    const normalUser = {
      id: 'u-no-orgs',
      email: 'no-orgs@example.com',
      passwordHash: validPasswordHash,
      fullName: 'No Orgs User',
      platformRole: null,
      isActive: true,
      deletedAt: null,
      sessionVersion: 1,
    } as User;

    mockUserQueryBuilder(normalUser);
    sessionServiceMock.getSelectableOrganizations.mockResolvedValue([]);

    await expect(
      authService.login({ email: normalUser.email, password: validPassword }),
    ).rejects.toThrow(UnauthorizedException);

    expect(refreshTokenRepoMock.save).not.toHaveBeenCalled();
    expect(auditServiceMock.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'auth.login_failed',
        entityType: 'User',
        entityId: normalUser.id,
        metadata: expect.objectContaining({
          reason: 'no_selectable_organizations',
        }),
      }),
      defaultManagerMock,
    );
  });

  it('autentica exitosamente a un usuario normal con organizaciones retornando accessToken: null y requiresOrganizationSelection: true', async () => {
    const normalUser = {
      id: 'u-orgs',
      email: 'user-orgs@example.com',
      passwordHash: validPasswordHash,
      fullName: 'User With Orgs',
      platformRole: null,
      isActive: true,
      deletedAt: null,
      sessionVersion: 1,
    } as User;

    const orgOptions = [
      {
        id: 'org-1',
        name: 'MSP Alfa',
        slug: 'msp-alfa',
        type: OrganizationType.MSP,
        mspId: 'org-1',
        role: Role.MSP_ADMIN,
      },
    ];

    mockUserQueryBuilder(normalUser);
    sessionServiceMock.getSelectableOrganizations.mockResolvedValue(orgOptions);

    const result = await authService.login({
      email: normalUser.email,
      password: validPassword,
    });

    expect(result.rawRefreshToken).toBeDefined();
    expect(refreshTokenRepoMock.save).toHaveBeenCalled();
    expect(tokenServiceMock.generateAccessToken).not.toHaveBeenCalled();

    expect(result.session).toEqual({
      accessToken: null,
      expiresIn: null,
      tokenType: null,
      requiresOrganizationSelection: true,
      user: {
        id: normalUser.id,
        email: normalUser.email,
        fullName: normalUser.fullName,
        platformRole: null,
      },
      activeOrganization: null,
      organizations: orgOptions,
    });

    expect(auditServiceMock.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'auth.login_succeeded',
        entityType: 'User',
        entityId: normalUser.id,
        metadata: {
          platform: false,
        },
      }),
      defaultManagerMock,
    );
  });

  describe('refresh', () => {
    it('responde 401, revoca la familia en DB y no emite auditoría si el usuario normal en sesión pendiente pierde todas sus organizaciones', async () => {
      const rawToken = 'test-raw-refresh-token';
      const familyId = 'family-test-uuid';
      const userId = 'u-pending-test';

      const initialToken = {
        id: 'rt-1',
        userId,
        familyId,
        tokenHash: 'dummy-hash',
        organizationId: null,
        expiresAt: new Date(Date.now() + 100000),
        revokedAt: null,
      } as RefreshToken;

      refreshTokenRepoMock.findOne.mockResolvedValue(initialToken);

      const user = {
        id: userId,
        email: 'pending@example.com',
        fullName: 'Pending User',
        platformRole: null,
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
      } as User;

      const refreshTokensUpdate = vi.fn().mockResolvedValue({ affected: 1 });
      const refreshTokenCreate = vi.fn();
      const refreshTokenSave = vi.fn();

      const managerMock = {
        query: vi.fn().mockResolvedValue([]),
        getRepository: vi.fn().mockImplementation((entity: unknown) => {
          if (
            entity === RefreshToken ||
            (typeof entity === 'function' && entity.name === 'RefreshToken')
          ) {
            return {
              findOne: vi.fn().mockResolvedValue(initialToken),
              update: refreshTokensUpdate,
              create: refreshTokenCreate,
              save: refreshTokenSave,
            };
          }
          if (
            entity === User ||
            (typeof entity === 'function' && entity.name === 'User')
          ) {
            return {
              findOne: vi.fn().mockResolvedValue(user),
            };
          }
          return {};
        }),
      };

      dataSourceMock.transaction.mockImplementation(
        async (cb: (m: unknown) => Promise<unknown>) => {
          return await cb(managerMock);
        },
      );

      sessionServiceMock.getSelectableOrganizations.mockResolvedValue([]);

      await expect(
        authService.refresh(rawToken, '127.0.0.1', 'Vitest-Agent'),
      ).rejects.toThrow(UnauthorizedException);

      // Comprobar que revoca la familia
      expect(refreshTokensUpdate).toHaveBeenCalledWith(
        { familyId, revokedAt: expect.anything() },
        { revokedAt: expect.any(Date) },
      );
      // No rota el token
      expect(refreshTokenCreate).not.toHaveBeenCalled();
      expect(refreshTokenSave).not.toHaveBeenCalled();
      // No emite eventos de auditoría espurios
      expect(auditServiceMock.record).not.toHaveBeenCalled();
    });

    it('rotación exitosa en sesión pendiente no genera ningún evento de auditoría en la transacción', async () => {
      const rawToken = 'test-raw-refresh-token';
      const familyId = 'family-test-uuid';
      const userId = 'u-pending-test';

      const initialToken = {
        id: 'rt-1',
        userId,
        familyId,
        tokenHash: 'dummy-hash',
        organizationId: null,
        expiresAt: new Date(Date.now() + 100000),
        revokedAt: null,
      } as RefreshToken;

      refreshTokenRepoMock.findOne.mockResolvedValue(initialToken);

      const user = {
        id: userId,
        email: 'pending@example.com',
        fullName: 'Pending User',
        platformRole: null,
        isActive: true,
        deletedAt: null,
        sessionVersion: 1,
      } as User;

      const orgOptions = [
        {
          id: 'org-1',
          name: 'MSP Test',
          slug: 'msp-test',
          type: OrganizationType.MSP,
          mspId: 'org-1',
          role: Role.MSP_ADMIN,
        },
      ];

      const refreshTokenCreate = vi.fn().mockImplementation((dto) => dto);
      const refreshTokenSave = vi
        .fn()
        .mockImplementation(async (entity) => entity);

      const managerMock = {
        query: vi.fn().mockResolvedValue([]),
        getRepository: vi.fn().mockImplementation((entity: unknown) => {
          if (
            entity === RefreshToken ||
            (typeof entity === 'function' && entity.name === 'RefreshToken')
          ) {
            return {
              findOne: vi.fn().mockResolvedValue(initialToken),
              create: refreshTokenCreate,
              save: refreshTokenSave,
            };
          }
          if (
            entity === User ||
            (typeof entity === 'function' && entity.name === 'User')
          ) {
            return {
              findOne: vi.fn().mockResolvedValue(user),
            };
          }
          return {};
        }),
      };

      dataSourceMock.transaction.mockImplementation(
        async (cb: (m: unknown) => Promise<unknown>) => {
          return await cb(managerMock);
        },
      );

      sessionServiceMock.getSelectableOrganizations.mockResolvedValue(
        orgOptions,
      );

      const result = await authService.refresh(
        rawToken,
        '127.0.0.1',
        'Vitest-Agent',
      );

      expect(result.rawRefreshToken).toBeDefined();
      expect(result.session.requiresOrganizationSelection).toBe(true);
      expect(result.session.accessToken).toBeNull();
      expect(result.session.organizations).toEqual(orgOptions);
      expect(refreshTokenCreate).toHaveBeenCalled();
      expect(refreshTokenSave).toHaveBeenCalled();
      // Sin eventos de auditoría por rotación
      expect(auditServiceMock.record).not.toHaveBeenCalled();
    });
  });

  describe('getMe', () => {
    const rawToken = 'valid-raw-refresh-token-base64url';
    const userId = 'user-uuid-1';
    const validExpiresAt = new Date(Date.now() + 1000000);

    it('rechaza con 401 si el refresh token está ausente o vacío', async () => {
      await expect(authService.getMe(undefined)).rejects.toThrow(
        UnauthorizedException,
      );
      await expect(authService.getMe('')).rejects.toThrow(
        UnauthorizedException,
      );
      await expect(authService.getMe('   ')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rechaza con 401 si el refresh token no existe en base de datos', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue(null);

      await expect(authService.getMe(rawToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rechaza con 401 si el refresh token está revocado', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue({
        id: 'rt-1',
        userId,
        expiresAt: validExpiresAt,
        revokedAt: new Date(),
      });

      await expect(authService.getMe(rawToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rechaza con 401 si el refresh token está expirado', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue({
        id: 'rt-1',
        userId,
        expiresAt: new Date(Date.now() - 1000),
        revokedAt: null,
      });

      await expect(authService.getMe(rawToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rechaza con 401 si el usuario no existe, está inactivo o fue eliminado', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue({
        id: 'rt-1',
        userId,
        expiresAt: validExpiresAt,
        revokedAt: null,
      });

      userRepoMock.findOne.mockResolvedValue(null);
      await expect(authService.getMe(rawToken)).rejects.toThrow(
        UnauthorizedException,
      );

      userRepoMock.findOne.mockResolvedValue({
        id: userId,
        isActive: false,
        deletedAt: null,
      });
      await expect(authService.getMe(rawToken)).rejects.toThrow(
        UnauthorizedException,
      );

      userRepoMock.findOne.mockResolvedValue({
        id: userId,
        isActive: true,
        deletedAt: new Date(),
      });
      await expect(authService.getMe(rawToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('retorna sesión de PLATFORM_ADMIN con organizations vacía y sin organización activa', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue({
        id: 'rt-1',
        userId,
        organizationId: null,
        expiresAt: validExpiresAt,
        revokedAt: null,
      });

      userRepoMock.findOne.mockResolvedValue({
        id: userId,
        email: 'admin@platform.com',
        fullName: 'Platform Admin',
        platformRole: Role.PLATFORM_ADMIN,
        isActive: true,
        deletedAt: null,
      });

      const res = await authService.getMe(rawToken);

      expect(res.accessToken).toBeNull();
      expect(res.expiresIn).toBeNull();
      expect(res.tokenType).toBeNull();
      expect(res.requiresOrganizationSelection).toBe(false);
      expect(res.activeOrganization).toBeNull();
      expect(res.organizations).toEqual([]);
      expect(res.user.platformRole).toBe(Role.PLATFORM_ADMIN);
      expect(refreshTokenRepoMock.save).not.toHaveBeenCalled();
    });

    it('retorna sesión pendiente con lista viva de organizaciones seleccionables', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue({
        id: 'rt-1',
        userId,
        organizationId: null,
        expiresAt: validExpiresAt,
        revokedAt: null,
      });

      const user = {
        id: userId,
        email: 'user@example.com',
        fullName: 'Normal User',
        platformRole: null,
        isActive: true,
        deletedAt: null,
      };
      userRepoMock.findOne.mockResolvedValue(user);

      const orgs = [
        {
          id: 'org-1',
          name: 'MSP One',
          slug: 'msp-one',
          type: OrganizationType.MSP,
          mspId: 'org-1',
          role: Role.MSP_ADMIN,
        },
      ];
      sessionServiceMock.getSelectableOrganizations.mockResolvedValue(orgs);

      const res = await authService.getMe(rawToken);

      expect(res.accessToken).toBeNull();
      expect(res.expiresIn).toBeNull();
      expect(res.tokenType).toBeNull();
      expect(res.requiresOrganizationSelection).toBe(true);
      expect(res.activeOrganization).toBeNull();
      expect(res.organizations).toEqual(orgs);
      expect(refreshTokenRepoMock.save).not.toHaveBeenCalled();
    });

    it('rechaza con 401 si un usuario normal en sesión pendiente ya no tiene organizaciones seleccionables', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue({
        id: 'rt-1',
        userId,
        organizationId: null,
        expiresAt: validExpiresAt,
        revokedAt: null,
      });

      userRepoMock.findOne.mockResolvedValue({
        id: userId,
        email: 'user@example.com',
        fullName: 'Normal User',
        platformRole: null,
        isActive: true,
        deletedAt: null,
      });

      sessionServiceMock.getSelectableOrganizations.mockResolvedValue([]);

      await expect(authService.getMe(rawToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rechaza con 401 si un usuario con organización activa pierde la validez de su contexto efectivo', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue({
        id: 'rt-1',
        userId,
        organizationId: 'org-1',
        expiresAt: validExpiresAt,
        revokedAt: null,
      });

      userRepoMock.findOne.mockResolvedValue({
        id: userId,
        email: 'user@example.com',
        fullName: 'Normal User',
        platformRole: null,
        isActive: true,
        deletedAt: null,
      });

      sessionServiceMock.resolveEffectiveContext.mockResolvedValue(null);

      await expect(authService.getMe(rawToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rechaza con 401 si la organización activa fue suspendida o eliminada en base de datos', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue({
        id: 'rt-1',
        userId,
        organizationId: 'org-1',
        expiresAt: validExpiresAt,
        revokedAt: null,
      });

      userRepoMock.findOne.mockResolvedValue({
        id: userId,
        email: 'user@example.com',
        fullName: 'Normal User',
        platformRole: null,
        isActive: true,
        deletedAt: null,
      });

      sessionServiceMock.resolveEffectiveContext.mockResolvedValue({
        orgId: 'org-1',
        mspId: 'org-1',
        role: Role.MSP_ADMIN,
      });

      organizationRepoMock.findOne.mockResolvedValue({
        id: 'org-1',
        status: OrganizationStatus.SUSPENDED,
        deletedAt: null,
      });

      await expect(authService.getMe(rawToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('retorna sesión con organización activa y lista viva de organizaciones seleccionables', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue({
        id: 'rt-1',
        userId,
        organizationId: 'org-1',
        expiresAt: validExpiresAt,
        revokedAt: null,
      });

      userRepoMock.findOne.mockResolvedValue({
        id: userId,
        email: 'user@example.com',
        fullName: 'Normal User',
        platformRole: null,
        isActive: true,
        deletedAt: null,
      });

      sessionServiceMock.resolveEffectiveContext.mockResolvedValue({
        orgId: 'org-1',
        mspId: 'org-1',
        role: Role.MSP_ADMIN,
      });

      organizationRepoMock.findOne.mockResolvedValue({
        id: 'org-1',
        name: 'MSP Active',
        slug: 'msp-active',
        type: OrganizationType.MSP,
        status: OrganizationStatus.ACTIVE,
        deletedAt: null,
      });

      const orgs = [
        {
          id: 'org-1',
          name: 'MSP Active',
          slug: 'msp-active',
          type: OrganizationType.MSP,
          mspId: 'org-1',
          role: Role.MSP_ADMIN,
        },
      ];
      sessionServiceMock.getSelectableOrganizations.mockResolvedValue(orgs);

      const res = await authService.getMe(rawToken);

      expect(res.accessToken).toBeNull();
      expect(res.expiresIn).toBeNull();
      expect(res.tokenType).toBeNull();
      expect(res.requiresOrganizationSelection).toBe(false);
      expect(res.activeOrganization).toEqual({
        id: 'org-1',
        name: 'MSP Active',
        slug: 'msp-active',
        type: OrganizationType.MSP,
        mspId: 'org-1',
        role: Role.MSP_ADMIN,
      });
      expect(res.organizations).toEqual(orgs);
      expect(refreshTokenRepoMock.save).not.toHaveBeenCalled();
    });
  });

  describe('getOrganizations', () => {
    const rawToken = 'valid-raw-refresh-token-base64url';
    const userId = 'user-uuid-1';
    const validExpiresAt = new Date(Date.now() + 1000000);

    it('retorna lista vacía para PLATFORM_ADMIN', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue({
        id: 'rt-1',
        userId,
        organizationId: null,
        expiresAt: validExpiresAt,
        revokedAt: null,
      });

      userRepoMock.findOne.mockResolvedValue({
        id: userId,
        email: 'admin@platform.com',
        platformRole: Role.PLATFORM_ADMIN,
        isActive: true,
        deletedAt: null,
      });

      const res = await authService.getOrganizations(rawToken);
      expect(res).toEqual({ organizations: [] });
      expect(refreshTokenRepoMock.save).not.toHaveBeenCalled();
    });

    it('retorna las organizaciones seleccionables para un usuario normal', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue({
        id: 'rt-1',
        userId,
        organizationId: null,
        expiresAt: validExpiresAt,
        revokedAt: null,
      });

      userRepoMock.findOne.mockResolvedValue({
        id: userId,
        email: 'user@example.com',
        platformRole: null,
        isActive: true,
        deletedAt: null,
      });

      const orgs = [
        {
          id: 'org-1',
          name: 'MSP Test',
          slug: 'msp-test',
          type: OrganizationType.MSP,
          mspId: 'org-1',
          role: Role.MSP_ADMIN,
        },
      ];
      sessionServiceMock.getSelectableOrganizations.mockResolvedValue(orgs);

      const res = await authService.getOrganizations(rawToken);
      expect(res).toEqual({ organizations: orgs });
      expect(refreshTokenRepoMock.save).not.toHaveBeenCalled();
    });

    it('rechaza con 401 si el usuario con organización activa pierde la validez de la misma', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue({
        id: 'rt-1',
        userId,
        organizationId: 'org-1',
        expiresAt: validExpiresAt,
        revokedAt: null,
      });

      userRepoMock.findOne.mockResolvedValue({
        id: userId,
        email: 'user@example.com',
        platformRole: null,
        isActive: true,
        deletedAt: null,
      });

      sessionServiceMock.resolveEffectiveContext.mockResolvedValue(null);

      await expect(authService.getOrganizations(rawToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rechaza con 401 si no hay sesión válida o token revocado', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue({
        id: 'rt-1',
        userId,
        expiresAt: validExpiresAt,
        revokedAt: new Date(),
      });

      await expect(authService.getOrganizations(rawToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('selectOrganization', () => {
    const rawToken = 'valid-raw-refresh-token-base64url';
    const familyId = 'family-select-uuid';
    const userId = 'user-select';
    const targetOrgId = 'org-dest';
    const validExpiresAt = new Date(Date.now() + 1000000);

    function buildToken(overrides: Partial<RefreshToken> = {}): RefreshToken {
      return {
        id: 'rt-current',
        userId,
        familyId,
        tokenHash: 'dummy-hash',
        organizationId: null,
        expiresAt: validExpiresAt,
        revokedAt: null,
        ...overrides,
      } as RefreshToken;
    }

    function buildUser(overrides: Partial<User> = {}): User {
      return {
        id: userId,
        email: 'select@example.com',
        fullName: 'Select User',
        platformRole: null,
        isActive: true,
        deletedAt: null,
        sessionVersion: 2,
        ...overrides,
      } as User;
    }

    function buildTargetOrg(
      overrides: Partial<Organization> = {},
    ): Organization {
      return {
        id: targetOrgId,
        name: 'Target MSP',
        slug: 'target-msp',
        type: OrganizationType.MSP,
        status: OrganizationStatus.ACTIVE,
        mspId: null,
        deletedAt: null,
        ...overrides,
      } as Organization;
    }

    function setupTransaction(params: {
      token: RefreshToken;
      user: User;
      targetOrg?: Organization | null;
    }) {
      const refreshUpdate = vi.fn().mockResolvedValue({ affected: 1 });
      const refreshCreate = vi.fn().mockImplementation((dto: unknown) => ({
        id: 'new-rt-id',
        ...(typeof dto === 'object' && dto !== null ? dto : {}),
      }));
      const refreshSave = vi
        .fn()
        .mockImplementation(async (entity: unknown) => entity);

      const managerMock = {
        query: vi.fn().mockResolvedValue([]),
        getRepository: vi.fn().mockImplementation((entity: unknown) => {
          if (
            entity === RefreshToken ||
            (typeof entity === 'function' && entity.name === 'RefreshToken')
          ) {
            return {
              findOne: vi.fn().mockResolvedValue(params.token),
              update: refreshUpdate,
              create: refreshCreate,
              save: refreshSave,
            };
          }
          if (
            entity === User ||
            (typeof entity === 'function' && entity.name === 'User')
          ) {
            return {
              findOne: vi.fn().mockResolvedValue(params.user),
            };
          }
          if (
            entity === Organization ||
            (typeof entity === 'function' && entity.name === 'Organization')
          ) {
            return {
              findOne: vi.fn().mockResolvedValue(params.targetOrg ?? null),
            };
          }
          return {};
        }),
      };

      dataSourceMock.transaction.mockImplementation(
        async (cb: (m: unknown) => Promise<unknown>) => cb(managerMock),
      );

      return { managerMock, refreshUpdate, refreshCreate, refreshSave };
    }

    it('rechaza con 401 si la cookie está ausente o vacía sin abrir transacción', async () => {
      await expect(
        authService.selectOrganization(undefined, {
          organizationId: targetOrgId,
        }),
      ).rejects.toThrow(UnauthorizedException);
      await expect(
        authService.selectOrganization('', { organizationId: targetOrgId }),
      ).rejects.toThrow(UnauthorizedException);
      await expect(
        authService.selectOrganization('   ', { organizationId: targetOrgId }),
      ).rejects.toThrow(UnauthorizedException);

      expect(dataSourceMock.transaction).not.toHaveBeenCalled();
    });

    it('rechaza con 401 si el token no existe en base de datos', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue(null);

      await expect(
        authService.selectOrganization(rawToken, {
          organizationId: targetOrgId,
        }),
      ).rejects.toThrow(UnauthorizedException);

      expect(dataSourceMock.transaction).not.toHaveBeenCalled();
    });

    it('ante reúso revoca la familia, audita auth.refresh_reused y responde 401', async () => {
      const token = buildToken({ revokedAt: new Date() });
      refreshTokenRepoMock.findOne.mockResolvedValue(token);
      const { refreshUpdate, refreshCreate, refreshSave } = setupTransaction({
        token,
        user: buildUser(),
      });

      await expect(
        authService.selectOrganization(rawToken, {
          organizationId: targetOrgId,
        }),
      ).rejects.toThrow(UnauthorizedException);

      expect(refreshUpdate).toHaveBeenCalledWith(
        { familyId, revokedAt: expect.anything() },
        { revokedAt: expect.any(Date) },
      );
      expect(refreshCreate).not.toHaveBeenCalled();
      expect(refreshSave).not.toHaveBeenCalled();
      expect(auditServiceMock.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.refresh_reused',
          entityType: 'RefreshToken',
          entityId: token.id,
          metadata: { familyId },
        }),
        expect.anything(),
      );
    });

    it('ante token expirado revoca la familia y responde 401 sin auditar', async () => {
      const token = buildToken({
        expiresAt: new Date(Date.now() - 1000),
      });
      refreshTokenRepoMock.findOne.mockResolvedValue(token);
      const { refreshUpdate, refreshCreate } = setupTransaction({
        token,
        user: buildUser(),
      });

      await expect(
        authService.selectOrganization(rawToken, {
          organizationId: targetOrgId,
        }),
      ).rejects.toThrow(UnauthorizedException);

      expect(refreshUpdate).toHaveBeenCalledWith(
        { familyId, revokedAt: expect.anything() },
        { revokedAt: expect.any(Date) },
      );
      expect(refreshCreate).not.toHaveBeenCalled();
      expect(auditServiceMock.record).not.toHaveBeenCalled();
    });

    it('ante usuario inactivo revoca la familia y responde 401', async () => {
      const token = buildToken();
      refreshTokenRepoMock.findOne.mockResolvedValue(token);
      const { refreshUpdate, refreshCreate } = setupTransaction({
        token,
        user: buildUser({ isActive: false }),
      });

      await expect(
        authService.selectOrganization(rawToken, {
          organizationId: targetOrgId,
        }),
      ).rejects.toThrow(UnauthorizedException);

      expect(refreshUpdate).toHaveBeenCalled();
      expect(refreshCreate).not.toHaveBeenCalled();
    });

    it('para PLATFORM_ADMIN responde 404, audita cross_tenant_denied y no rota ni revoca', async () => {
      const token = buildToken();
      refreshTokenRepoMock.findOne.mockResolvedValue(token);
      const { refreshUpdate, refreshCreate, refreshSave } = setupTransaction({
        token,
        user: buildUser({ platformRole: Role.PLATFORM_ADMIN }),
      });

      await expect(
        authService.selectOrganization(rawToken, {
          organizationId: targetOrgId,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(refreshUpdate).not.toHaveBeenCalled();
      expect(refreshCreate).not.toHaveBeenCalled();
      expect(refreshSave).not.toHaveBeenCalled();
      expect(sessionServiceMock.resolveEffectiveContext).not.toHaveBeenCalled();
      expect(auditServiceMock.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'Organization',
          entityId: targetOrgId,
          organizationId: null,
          metadata: { attemptedOrganizationId: targetOrgId },
        }),
        expect.anything(),
      );
    });

    it('responde 404, audita cross_tenant_denied y no rota si no tiene acceso a la organización', async () => {
      const token = buildToken();
      refreshTokenRepoMock.findOne.mockResolvedValue(token);
      const { refreshUpdate, refreshCreate, refreshSave } = setupTransaction({
        token,
        user: buildUser(),
      });
      sessionServiceMock.resolveEffectiveContext.mockResolvedValue(null);

      await expect(
        authService.selectOrganization(rawToken, {
          organizationId: targetOrgId,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(refreshUpdate).not.toHaveBeenCalled();
      expect(refreshCreate).not.toHaveBeenCalled();
      expect(refreshSave).not.toHaveBeenCalled();
      expect(auditServiceMock.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityId: targetOrgId,
          metadata: { attemptedOrganizationId: targetOrgId },
        }),
        expect.anything(),
      );
    });

    it('responde 404 si la organización destino está suspendida, sin rotar ni revocar', async () => {
      const token = buildToken();
      refreshTokenRepoMock.findOne.mockResolvedValue(token);
      const { refreshUpdate, refreshCreate } = setupTransaction({
        token,
        user: buildUser(),
        targetOrg: buildTargetOrg({ status: OrganizationStatus.SUSPENDED }),
      });
      sessionServiceMock.resolveEffectiveContext.mockResolvedValue({
        orgId: targetOrgId,
        mspId: targetOrgId,
        role: Role.MSP_ADMIN,
      });

      await expect(
        authService.selectOrganization(rawToken, {
          organizationId: targetOrgId,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(refreshUpdate).not.toHaveBeenCalled();
      expect(refreshCreate).not.toHaveBeenCalled();
      expect(auditServiceMock.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'auth.cross_tenant_denied' }),
        expect.anything(),
      );
    });

    it('selecciona la organización: rota el token, emite access token y audita organization_selected', async () => {
      const token = buildToken();
      const user = buildUser();
      const targetOrg = buildTargetOrg();
      refreshTokenRepoMock.findOne.mockResolvedValue(token);
      const { refreshCreate, refreshSave } = setupTransaction({
        token,
        user,
        targetOrg,
      });

      sessionServiceMock.resolveEffectiveContext.mockResolvedValue({
        orgId: targetOrgId,
        mspId: targetOrgId,
        role: Role.MSP_ADMIN,
      });
      const organizations = [
        {
          id: targetOrgId,
          name: targetOrg.name,
          slug: targetOrg.slug,
          type: OrganizationType.MSP,
          mspId: targetOrgId,
          role: Role.MSP_ADMIN,
        },
      ];
      sessionServiceMock.getSelectableOrganizations.mockResolvedValue(
        organizations,
      );

      const result = await authService.selectOrganization(
        rawToken,
        { organizationId: targetOrgId },
        '127.0.0.1',
        'Vitest-Agent',
      );

      expect(result.rawRefreshToken).toBeDefined();
      expect(result.rawRefreshToken.length).toBe(43);
      expect(refreshCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          userId,
          familyId,
          organizationId: targetOrgId,
          revokedAt: null,
        }),
      );
      expect(refreshSave).toHaveBeenCalledTimes(2);
      expect(tokenServiceMock.generateAccessToken).toHaveBeenCalledWith({
        userId,
        orgId: targetOrgId,
        mspId: targetOrgId,
        role: Role.MSP_ADMIN,
        platformRole: null,
        sessionVersion: user.sessionVersion,
      });

      expect(result.session).toEqual({
        accessToken: 'mocked.jwt.token',
        expiresIn: 900,
        tokenType: 'Bearer',
        requiresOrganizationSelection: false,
        user: {
          id: userId,
          email: user.email,
          fullName: user.fullName,
          platformRole: null,
        },
        activeOrganization: {
          id: targetOrgId,
          name: targetOrg.name,
          slug: targetOrg.slug,
          type: OrganizationType.MSP,
          mspId: targetOrgId,
          role: Role.MSP_ADMIN,
        },
        organizations,
      });

      expect(auditServiceMock.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.organization_selected',
          entityType: 'Organization',
          entityId: targetOrgId,
          organizationId: targetOrgId,
          metadata: { fromOrganizationId: null },
        }),
        expect.anything(),
      );
    });
  });

  describe('logout', () => {
    const rawToken = 'valid-raw-refresh-token-base64url';
    const familyId = 'family-logout-uuid';
    const userId = 'user-logout';
    const sessionId = 'rt-logout-current';

    function buildToken(overrides: Partial<RefreshToken> = {}): RefreshToken {
      return {
        id: sessionId,
        userId,
        familyId,
        tokenHash: 'dummy-hash',
        organizationId: null,
        expiresAt: new Date(Date.now() + 1000000),
        revokedAt: null,
        ...overrides,
      } as RefreshToken;
    }

    function setupTransaction(params: {
      token: RefreshToken | null;
      affected?: number;
    }) {
      const refreshUpdate = vi
        .fn()
        .mockResolvedValue({ affected: params.affected ?? 1 });
      const refreshFindOne = vi.fn().mockResolvedValue(params.token);

      const managerMock = {
        query: vi.fn().mockResolvedValue([]),
        getRepository: vi.fn().mockImplementation((entity: unknown) => {
          if (
            entity === RefreshToken ||
            (typeof entity === 'function' && entity.name === 'RefreshToken')
          ) {
            return {
              findOne: refreshFindOne,
              update: refreshUpdate,
            };
          }
          return {};
        }),
      };

      dataSourceMock.transaction.mockImplementation(
        async (cb: (m: unknown) => Promise<unknown>) => cb(managerMock),
      );

      return { managerMock, refreshUpdate, refreshFindOne };
    }

    it('sin cookie no abre transacción, no consulta tokens ni audita', async () => {
      await expect(authService.logout(undefined)).resolves.toBeUndefined();
      await expect(authService.logout('')).resolves.toBeUndefined();
      await expect(authService.logout('   ')).resolves.toBeUndefined();

      expect(refreshTokenRepoMock.findOne).not.toHaveBeenCalled();
      expect(dataSourceMock.transaction).not.toHaveBeenCalled();
      expect(auditServiceMock.record).not.toHaveBeenCalled();
    });

    it('con token inexistente retorna sin error, sin transacción ni auditoría', async () => {
      refreshTokenRepoMock.findOne.mockResolvedValue(null);

      await expect(authService.logout(rawToken)).resolves.toBeUndefined();

      expect(dataSourceMock.transaction).not.toHaveBeenCalled();
      expect(auditServiceMock.record).not.toHaveBeenCalled();
    });

    it('revoca todos los tokens activos de la familia y audita auth.logout en la transacción', async () => {
      const initialToken = buildToken();
      refreshTokenRepoMock.findOne.mockResolvedValue(initialToken);
      const { refreshUpdate } = setupTransaction({
        token: initialToken,
        affected: 2,
      });

      await expect(
        authService.logout(rawToken, '127.0.0.1', 'Vitest-Agent'),
      ).resolves.toBeUndefined();

      expect(refreshUpdate).toHaveBeenCalledWith(
        { familyId, revokedAt: expect.anything() },
        { revokedAt: expect.any(Date) },
      );
      expect(auditServiceMock.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.logout',
          entityType: 'RefreshToken',
          entityId: sessionId,
          organizationId: null,
          metadata: { familyId },
          ipAddress: '127.0.0.1',
          userAgent: 'Vitest-Agent',
        }),
        expect.anything(),
      );
    });

    it('sobre una familia ya revocada no falla y no duplica la auditoría', async () => {
      const initialToken = buildToken({ revokedAt: new Date() });
      refreshTokenRepoMock.findOne.mockResolvedValue(initialToken);
      const { refreshUpdate } = setupTransaction({
        token: initialToken,
        affected: 0,
      });

      await expect(authService.logout(rawToken)).resolves.toBeUndefined();

      expect(refreshUpdate).toHaveBeenCalled();
      expect(auditServiceMock.record).not.toHaveBeenCalled();
    });
  });
});
