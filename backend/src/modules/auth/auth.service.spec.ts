import { createHash } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import bcrypt from 'bcrypt';
import type { DataSource, Repository } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import type { RefreshToken } from '../../database/entities/refresh-token.entity.js';
import type { User } from '../../database/entities/user.entity.js';
import type { AuditService } from '../audit/audit.service.js';
import { AuthService } from './auth.service.js';
import type { SessionService } from './session.service.js';
import type { TokenService } from './token.service.js';

describe('AuthService', () => {
  let authService: AuthService;
  let userRepoMock: {
    createQueryBuilder: ReturnType<typeof vi.fn>;
  };
  let refreshTokenRepoMock: {
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };
  let sessionServiceMock: {
    getSelectableOrganizations: ReturnType<typeof vi.fn>;
  };
  let tokenServiceMock: {
    generateAccessToken: ReturnType<typeof vi.fn>;
    getTtlSeconds: ReturnType<typeof vi.fn>;
  };
  let auditServiceMock: {
    record: ReturnType<typeof vi.fn>;
  };

  const validPassword = 'SecurePassword123!';
  let validPasswordHash: string;

  beforeEach(async () => {
    validPasswordHash = await bcrypt.hash(validPassword, 10);

    userRepoMock = {
      createQueryBuilder: vi.fn(),
    };

    refreshTokenRepoMock = {
      create: vi.fn().mockImplementation((dto: unknown) => ({
        id: 'rt-id',
        ...(typeof dto === 'object' && dto !== null ? dto : {}),
      })),
      save: vi.fn().mockImplementation(async (entity: unknown) => entity),
    };

    sessionServiceMock = {
      getSelectableOrganizations: vi.fn(),
    };

    tokenServiceMock = {
      generateAccessToken: vi.fn().mockReturnValue('mocked.jwt.token'),
      getTtlSeconds: vi.fn().mockReturnValue(900),
    };

    auditServiceMock = {
      record: vi.fn().mockResolvedValue({ id: 'audit-id' }),
    };

    const dataSourceMock = {
      transaction: vi.fn(),
    };

    authService = new AuthService(
      userRepoMock as unknown as Repository<User>,
      refreshTokenRepoMock as unknown as Repository<RefreshToken>,
      dataSourceMock as unknown as DataSource,
      sessionServiceMock as unknown as SessionService,
      tokenServiceMock as unknown as TokenService,
      auditServiceMock as unknown as AuditService,
    );
  });

  function mockUserQueryBuilder(userToReturn: User | null) {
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
      authService.login({ email, password: longPassword }, '127.0.0.1', 'Vitest-Agent'),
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
    );
  });
});
