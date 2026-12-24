import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseModule } from '../src/database/database.module.js';
import { Role } from '../src/database/entities/enums.js';
import { User } from '../src/database/entities/user.entity.js';
import { PlatformBootstrapService } from '../src/modules/platform/platform-bootstrap.service.js';
import { PlatformModule } from '../src/modules/platform/platform.module.js';
import { truncateAll } from './helpers/test-db.js';

describe('PlatformBootstrapService (e2e)', () => {
  let moduleRef: TestingModule;
  let dataSource: DataSource;
  let service: PlatformBootstrapService;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, cache: true }),
        DatabaseModule,
        PlatformModule,
      ],
    }).compile();

    dataSource = moduleRef.get(DataSource);
    service = moduleRef.get(PlatformBootstrapService);
  });

  afterAll(async () => {
    if (moduleRef) {
      await moduleRef.close();
    }
  });

  beforeEach(async () => {
    await truncateAll(dataSource);
  });

  it('crea el primer administrador de plataforma y registra la auditoría', async () => {
    const created = await service.createFirstPlatformAdmin({
      email: '  Admin@NexoIT.Test  ',
      fullName: '  Ana García  ',
      password: 'ClaveSegura!2026',
    });

    expect(created.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );

    const saved = await dataSource
      .getRepository(User)
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.id = :id', { id: created.id })
      .getOneOrFail();
    expect(saved).toMatchObject({
      email: 'admin@nexoit.test',
      fullName: 'Ana García',
      platformRole: Role.PLATFORM_ADMIN,
      isActive: true,
      sessionVersion: 0,
    });
    expect(saved.passwordHash).toMatch(/^\$2b\$12\$/);
    await expect(
      bcrypt.compare('ClaveSegura!2026', saved.passwordHash),
    ).resolves.toBe(true);
    expect(saved.passwordHash).not.toContain('ClaveSegura!2026');

    const auditLogs = (await dataSource.query(
      `SELECT action, entity_type, entity_id, actor_user_id, organization_id, metadata
       FROM audit_logs
       WHERE action = 'platform_admin.created'`,
    )) as Array<{
      action: string;
      entity_type: string;
      entity_id: string;
      actor_user_id: string | null;
      organization_id: string | null;
      metadata: Record<string, unknown>;
    }>;

    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0]).toEqual({
      action: 'platform_admin.created',
      entity_type: 'User',
      entity_id: created.id,
      actor_user_id: null,
      organization_id: null,
      metadata: { source: 'cli' },
    });
    expect(JSON.stringify(auditLogs[0].metadata)).not.toContain('password');
    expect(JSON.stringify(auditLogs[0].metadata)).not.toContain(
      saved.passwordHash,
    );
  });

  it('aborta si ya existe un administrador activo y no crea otro', async () => {
    const userRepo = dataSource.getRepository(User);
    await userRepo.save(
      userRepo.create({
        id: randomUUID(),
        email: 'activo@nexoit.test',
        passwordHash: await bcrypt.hash('ClaveSegura!2026', 10),
        fullName: 'Admin Activo',
        platformRole: Role.PLATFORM_ADMIN,
        isActive: true,
        sessionVersion: 0,
      }),
    );

    await expect(
      service.createFirstPlatformAdmin({
        email: 'nuevo@nexoit.test',
        fullName: 'Nuevo Admin',
        password: 'ClaveSegura!2026',
      }),
    ).rejects.toThrow(ConflictException);

    await expect(
      service.createFirstPlatformAdmin({
        email: 'nuevo@nexoit.test',
        fullName: 'Nuevo Admin',
        password: 'ClaveSegura!2026',
      }),
    ).rejects.toThrow(
      'Ya existe un administrador de plataforma activo. No se creó ninguno.',
    );

    const users = await userRepo.find({ withDeleted: true });
    expect(users).toHaveLength(1);
    expect(users[0].email).toBe('activo@nexoit.test');
  });

  it('aborta si el email ya está registrado, incluso dado de baja, sin modificar el usuario', async () => {
    const userRepo = dataSource.getRepository(User);
    const existing = await userRepo.save(
      userRepo.create({
        id: randomUUID(),
        email: 'registrado@nexoit.test',
        passwordHash: await bcrypt.hash('ClaveOriginal!2026', 10),
        fullName: 'Usuario Existente',
        platformRole: null,
        isActive: false,
        sessionVersion: 3,
      }),
    );
    await userRepo.softDelete(existing.id);

    await expect(
      service.createFirstPlatformAdmin({
        email: '  REGISTRADO@NEXOIT.TEST  ',
        fullName: 'Otro Nombre',
        password: 'ClaveSegura!2026',
      }),
    ).rejects.toThrow('El correo electrónico ya se encuentra registrado');

    const persisted = await userRepo
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .withDeleted()
      .where('user.id = :id', { id: existing.id })
      .getOne();
    expect(persisted).not.toBeNull();
    expect(persisted).toMatchObject({
      email: 'registrado@nexoit.test',
      fullName: 'Usuario Existente',
      platformRole: null,
      isActive: false,
      sessionVersion: 3,
    });
    expect(persisted?.deletedAt).not.toBeNull();
    await expect(
      bcrypt.compare('ClaveOriginal!2026', persisted!.passwordHash),
    ).resolves.toBe(true);
  });

  it('dos creaciones simultáneas producen un solo administrador', async () => {
    const [first, second] = await Promise.allSettled([
      service.createFirstPlatformAdmin({
        email: 'primero@nexoit.test',
        fullName: 'Primero',
        password: 'ClaveSegura!2026',
      }),
      service.createFirstPlatformAdmin({
        email: 'segundo@nexoit.test',
        fullName: 'Segundo',
        password: 'ClaveSegura!2026',
      }),
    ]);

    const fulfilled = [first, second].filter(
      (result): result is PromiseFulfilledResult<User> =>
        result.status === 'fulfilled',
    );
    const rejected = [first, second].filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ConflictException);
    expect((rejected[0].reason as ConflictException).message).toBe(
      'Ya existe un administrador de plataforma activo. No se creó ninguno.',
    );

    const admins = await dataSource.getRepository(User).find({
      where: { platformRole: Role.PLATFORM_ADMIN },
      withDeleted: true,
    });
    expect(admins).toHaveLength(1);
    expect(['primero@nexoit.test', 'segundo@nexoit.test']).toContain(
      admins[0].email,
    );

    const auditLogs = (await dataSource.query(
      `SELECT action FROM audit_logs WHERE action = 'platform_admin.created'`,
    )) as Array<{ action: string }>;
    expect(auditLogs).toHaveLength(1);
  });
});
