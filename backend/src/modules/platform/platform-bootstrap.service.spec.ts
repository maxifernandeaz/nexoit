import { BadRequestException, ConflictException } from '@nestjs/common';
import bcrypt from 'bcrypt';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { deriveAdvisoryLockKey } from '../../common/utils/advisory-lock.util.js';
import { Role } from '../../database/entities/enums.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { PasswordPolicyService } from '../auth/password-policy.service.js';
import {
  ACTIVE_PLATFORM_ADMIN_EXISTS_MESSAGE,
  EMAIL_ALREADY_REGISTERED_MESSAGE,
  INVALID_EMAIL_MESSAGE,
  INVALID_FULL_NAME_MESSAGE,
  PLATFORM_ADMIN_BOOTSTRAP_LOCK,
  PLATFORM_ADMIN_CREATED_ACTION,
  PlatformBootstrapService,
} from './platform-bootstrap.service.js';

const VALID_PASSWORD = 'ClaveSegura!2026';

type Mocks = {
  service: PlatformBootstrapService;
  userRepository: {
    count: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };
  manager: EntityManager;
  transaction: ReturnType<typeof vi.fn>;
  auditRecord: ReturnType<typeof vi.fn>;
};

function createService(
  overrides: { activeAdminCount?: number; emailCount?: number } = {},
): Mocks {
  const activeAdminCount = overrides.activeAdminCount ?? 0;
  const emailCount = overrides.emailCount ?? 0;

  const userRepository = {
    count: vi.fn(async (options: { where: Record<string, unknown> }) =>
      options.where.platformRole === Role.PLATFORM_ADMIN &&
      options.where.isActive === true
        ? activeAdminCount
        : emailCount,
    ),
    create: vi.fn((data: Partial<User>) => ({ ...data }) as User),
    save: vi.fn(async (user: User) => ({
      ...user,
      id: '11111111-1111-4111-8111-111111111111',
    })),
  };

  const manager = {
    query: vi.fn(async () => []),
    getRepository: vi.fn(() => userRepository),
  } as unknown as EntityManager;

  const transaction = vi.fn(
    async (callback: (manager: EntityManager) => Promise<unknown>) =>
      await callback(manager),
  );

  const auditRecord = vi.fn(async () => ({}));

  const service = new PlatformBootstrapService(
    { transaction } as unknown as DataSource,
    userRepository as unknown as Repository<User>,
    new PasswordPolicyService(),
    { record: auditRecord } as unknown as AuditService,
  );

  return {
    service,
    userRepository,
    manager,
    transaction,
    auditRecord,
  };
}

describe('PlatformBootstrapService (unit)', () => {
  describe('validaciones', () => {
    it('normaliza el email con trim y minúsculas', () => {
      const { service } = createService();
      expect(service.normalizeEmail('  Admin@NexoIT.Test  ')).toBe(
        'admin@nexoit.test',
      );
      expect(service.validateEmail('  Admin@NexoIT.Test  ')).toBe(
        'admin@nexoit.test',
      );
    });

    it('rechaza un email mal formado', () => {
      const { service } = createService();
      expect(() => service.validateEmail('no-es-un-email')).toThrow(
        new BadRequestException(INVALID_EMAIL_MESSAGE),
      );
    });

    it('normaliza el nombre y acepta longitudes entre 2 y 120', () => {
      const { service } = createService();
      expect(service.validateFullName('  Ana García  ')).toBe('Ana García');
      expect(service.validateFullName('a'.repeat(120))).toBe('a'.repeat(120));
    });

    it('rechaza nombres fuera de rango o con caracteres de control', () => {
      const { service } = createService();
      expect(() => service.validateFullName(' a ')).toThrow(
        new BadRequestException(INVALID_FULL_NAME_MESSAGE),
      );
      expect(() => service.validateFullName('a'.repeat(121))).toThrow(
        new BadRequestException(INVALID_FULL_NAME_MESSAGE),
      );
      expect(() => service.validateFullName('Ana\nGarcía')).toThrow(
        new BadRequestException(INVALID_FULL_NAME_MESSAGE),
      );
    });

    it('valida la contraseña con el contexto de email y nombre', () => {
      const { service } = createService();
      expect(() =>
        service.validatePassword('corta', {
          email: 'admin@nexoit.test',
          fullName: 'Ana García',
        }),
      ).toThrow(BadRequestException);

      try {
        service.validatePassword('corta', {
          email: 'admin@nexoit.test',
          fullName: 'Ana García',
        });
      } catch (error: unknown) {
        expect((error as BadRequestException).getResponse()).toMatchObject({
          statusCode: 400,
          message: [
            'La contraseña debe tener al menos 12 caracteres.',
            'La contraseña debe contener al menos 3 de las 4 clases de caracteres: mayúsculas, minúsculas, números y símbolos.',
          ],
        });
      }
    });
  });

  describe('consultas', () => {
    it('detecta si hay un administrador activo sin incluir dados de baja', async () => {
      const { service, userRepository } = createService({
        activeAdminCount: 1,
      });
      await expect(service.hasActivePlatformAdmin()).resolves.toBe(true);
      expect(userRepository.count).toHaveBeenCalledWith({
        where: { platformRole: Role.PLATFORM_ADMIN, isActive: true },
        withDeleted: false,
      });
    });

    it('detecta si un email está registrado incluyendo usuarios dados de baja', async () => {
      const { service, userRepository } = createService({ emailCount: 1 });
      await expect(
        service.isEmailRegistered(' Admin@NexoIT.Test '),
      ).resolves.toBe(true);
      expect(userRepository.count).toHaveBeenCalledWith({
        where: { email: 'admin@nexoit.test' },
        withDeleted: true,
      });
    });
  });

  describe('createFirstPlatformAdmin', () => {
    it('crea el administrador con hash bcrypt costo 12 y registra la auditoría', async () => {
      const { service, manager, userRepository, auditRecord } = createService();
      const created = await service.createFirstPlatformAdmin({
        email: '  Admin@NexoIT.Test  ',
        fullName: '  Ana García  ',
        password: VALID_PASSWORD,
      });

      expect(manager.query).toHaveBeenCalledTimes(2);
      const expectedKeys = [
        deriveAdvisoryLockKey(PLATFORM_ADMIN_BOOTSTRAP_LOCK),
        deriveAdvisoryLockKey('email:admin@nexoit.test'),
      ].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      expect(manager.query).toHaveBeenNthCalledWith(
        1,
        'SELECT pg_advisory_xact_lock($1::bigint)',
        [expectedKeys[0].toString()],
      );
      expect(manager.query).toHaveBeenNthCalledWith(
        2,
        'SELECT pg_advisory_xact_lock($1::bigint)',
        [expectedKeys[1].toString()],
      );

      expect(userRepository.create).toHaveBeenCalledWith({
        email: 'admin@nexoit.test',
        fullName: 'Ana García',
        passwordHash: expect.any(String) as string,
        platformRole: Role.PLATFORM_ADMIN,
        isActive: true,
        sessionVersion: 0,
      });

      const saved = userRepository.save.mock.calls[0][0] as User;
      expect(saved.passwordHash.startsWith('$2b$12$')).toBe(true);
      await expect(
        bcrypt.compare(VALID_PASSWORD, saved.passwordHash),
      ).resolves.toBe(true);

      expect(created).toMatchObject({
        email: 'admin@nexoit.test',
        fullName: 'Ana García',
        platformRole: Role.PLATFORM_ADMIN,
        isActive: true,
        sessionVersion: 0,
      });

      expect(auditRecord).toHaveBeenCalledWith(
        {
          action: PLATFORM_ADMIN_CREATED_ACTION,
          entityType: 'User',
          entityId: created.id,
          actorUserId: null,
          organizationId: null,
          metadata: { source: 'cli' },
        },
        manager,
      );
    });

    it('aborta si ya existe un administrador activo', async () => {
      const { service, userRepository, auditRecord } = createService({
        activeAdminCount: 1,
      });
      await expect(
        service.createFirstPlatformAdmin({
          email: 'nuevo@nexoit.test',
          fullName: 'Nuevo Admin',
          password: VALID_PASSWORD,
        }),
      ).rejects.toThrow(
        new ConflictException(ACTIVE_PLATFORM_ADMIN_EXISTS_MESSAGE),
      );
      expect(userRepository.save).not.toHaveBeenCalled();
      expect(auditRecord).not.toHaveBeenCalled();
    });

    it('aborta si el email ya está registrado', async () => {
      const { service, userRepository, auditRecord } = createService({
        emailCount: 1,
      });
      await expect(
        service.createFirstPlatformAdmin({
          email: 'registrado@nexoit.test',
          fullName: 'Nuevo Admin',
          password: VALID_PASSWORD,
        }),
      ).rejects.toThrow(
        new ConflictException(EMAIL_ALREADY_REGISTERED_MESSAGE),
      );
      expect(userRepository.save).not.toHaveBeenCalled();
      expect(auditRecord).not.toHaveBeenCalled();
    });

    it('convierte una violación de unicidad 23505 en ConflictException', async () => {
      const { service, userRepository } = createService();
      userRepository.save.mockRejectedValueOnce({
        code: '23505',
        constraint: 'UQ_97672ac88f789774dd47f7c8be3',
      });

      await expect(
        service.createFirstPlatformAdmin({
          email: 'nuevo@nexoit.test',
          fullName: 'Nuevo Admin',
          password: VALID_PASSWORD,
        }),
      ).rejects.toThrow(
        new ConflictException(EMAIL_ALREADY_REGISTERED_MESSAGE),
      );
    });

    it('valida los datos antes de abrir la transacción', async () => {
      const { service, transaction } = createService();
      await expect(
        service.createFirstPlatformAdmin({
          email: 'invalido',
          fullName: 'Nuevo Admin',
          password: VALID_PASSWORD,
        }),
      ).rejects.toThrow(new BadRequestException(INVALID_EMAIL_MESSAGE));
      expect(transaction).not.toHaveBeenCalled();
    });
  });
});
