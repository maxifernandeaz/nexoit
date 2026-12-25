import { describe, expect, it, vi } from 'vitest';
import { EntityManager, Repository } from 'typeorm';
import { AuditLog } from '../../database/entities/audit-log.entity.js';
import {
  AuditService,
  RecordAuditEventInput,
  truncateUserAgent,
  validateMetadata,
} from './audit.service.js';

describe('AuditService', () => {
  const createMockRepo = () => {
    return {
      create: vi.fn((data: unknown) => data as AuditLog),
      save: vi.fn(async (data: unknown) => ({
        id: 'mock-audit-id',
        createdAt: new Date(),
        ...(data as object),
      })),
    } as unknown as Repository<AuditLog>;
  };

  describe('truncateUserAgent - Manejo seguro de Unicode', () => {
    it('debe devolver null si el userAgent es undefined, null o vacío', () => {
      expect(truncateUserAgent(undefined)).toBeNull();
      expect(truncateUserAgent(null)).toBeNull();
      expect(truncateUserAgent('')).toBeNull();
    });

    it('debe mantener intacto un userAgent de 512 caracteres o menos', () => {
      const shortUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
      expect(truncateUserAgent(shortUa)).toBe(shortUa);

      const exact512 = 'a'.repeat(512);
      expect(truncateUserAgent(exact512)).toBe(exact512);
    });

    it('debe truncar a exactamente 512 caracteres cuando supera el límite (ASCII)', () => {
      const longUa = 'a'.repeat(600);
      const truncated = truncateUserAgent(longUa);
      expect(truncated).toHaveLength(512);
      expect(truncated).toBe('a'.repeat(512));
    });

    it('debe preservar emojis intactos cuando están en el límite de 512 puntos de código', () => {
      // 511 caracteres ASCII + 1 emoji (1 punto de código, 2 unidades UTF-16)
      // Array.from(ua).length === 512, pero ua.length === 513
      const uaWithEmojiAtLimit = 'a'.repeat(511) + '🚀';
      expect(Array.from(uaWithEmojiAtLimit).length).toBe(512);
      expect(uaWithEmojiAtLimit.length).toBe(513);

      const result = truncateUserAgent(uaWithEmojiAtLimit);
      expect(result).toBe(uaWithEmojiAtLimit);
      expect(Array.from(result!).length).toBe(512);
      expect(result!.endsWith('🚀')).toBe(true);
    });

    it('no debe partir un par sustituto de un emoji que caería después del límite 512', () => {
      // 512 caracteres ASCII + 1 emoji después del límite (punto de código 513)
      const uaExceedingWithEmoji = 'a'.repeat(512) + '🚀';
      expect(Array.from(uaExceedingWithEmoji).length).toBe(513);

      const result = truncateUserAgent(uaExceedingWithEmoji);
      expect(result).toHaveLength(512);
      expect(Array.from(result!).length).toBe(512);
      expect(result).toBe('a'.repeat(512));

      // Verificar que no quedan surrogates huérfanos en ninguna posición
      const hasLoneSurrogate =
        /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(
          result!,
        );
      expect(hasLoneSurrogate).toBe(false);
    });
  });

  describe('validateMetadata - Validación recursiva de claves prohibidas', () => {
    it('debe permitir metadatos seguros documentados en la especificación', () => {
      expect(() =>
        validateMetadata({
          emailHash: 'a1b2c3d4e5f6',
          reason: 'invalid_credentials',
        }),
      ).not.toThrow();

      expect(() =>
        validateMetadata({
          platform: true,
        }),
      ).not.toThrow();

      expect(() =>
        validateMetadata({
          familyId: '123e4567-e89b-12d3-a456-426614174000',
        }),
      ).not.toThrow();

      expect(() =>
        validateMetadata({
          fromOrganizationId: 'org-origin-uuid',
        }),
      ).not.toThrow();

      expect(() =>
        validateMetadata({
          attemptedOrganizationId: 'org-target-uuid',
        }),
      ).not.toThrow();
    });

    it('debe rechazar claves prohibidas en el primer nivel (case-insensitive)', () => {
      expect(() => validateMetadata({ password: 'secret' })).toThrowError(
        /Metadata contiene una clave prohibida por seguridad: "password"/,
      );
      expect(() => validateMetadata({ passwordHash: 'hash' })).toThrowError(
        /clave prohibida/,
      );
      expect(() => validateMetadata({ PASSWORD_HASH: 'hash' })).toThrowError(
        /clave prohibida/,
      );
      expect(() => validateMetadata({ token: 'abc' })).toThrowError(
        /clave prohibida/,
      );
      expect(() => validateMetadata({ accessToken: 'abc' })).toThrowError(
        /clave prohibida/,
      );
      expect(() => validateMetadata({ refreshToken: 'abc' })).toThrowError(
        /clave prohibida/,
      );
      expect(() => validateMetadata({ tokenHash: 'abc' })).toThrowError(
        /clave prohibida/,
      );
      expect(() => validateMetadata({ secret: 'abc' })).toThrowError(
        /clave prohibida/,
      );
      expect(() => validateMetadata({ cookie: 'abc' })).toThrowError(
        /clave prohibida/,
      );
      expect(() => validateMetadata({ authorization: 'abc' })).toThrowError(
        /clave prohibida/,
      );
    });

    it('debe rechazar claves prohibidas anidadas en objetos', () => {
      const nested = {
        meta: {
          authDetails: {
            user_password: '123',
          },
        },
      };

      expect(() => validateMetadata(nested)).toThrowError(
        /Metadata contiene una clave prohibida por seguridad: "meta.authDetails.user_password"/,
      );
    });

    it('debe rechazar claves prohibidas anidadas en arrays', () => {
      const withArray = {
        events: [{ id: 1 }, { raw_token: 'secret-token' }],
      };

      expect(() => validateMetadata(withArray)).toThrowError(
        /Metadata contiene una clave prohibida por seguridad: "events\[1\].raw_token"/,
      );
    });
  });

  describe('record - Mapeo de columnas y persistencia', () => {
    it('debe mapear correctamente las columnas y utilizar el repositorio inyectado por defecto', async () => {
      const defaultRepo = createMockRepo();
      const service = new AuditService(defaultRepo);

      const input: RecordAuditEventInput = {
        action: 'auth.login_succeeded',
        entityType: 'User',
        entityId: 'user-uuid-1',
        actorUserId: 'user-uuid-1',
        organizationId: null,
        metadata: { platform: true },
        ipAddress: '192.168.1.100',
        userAgent: 'Mozilla/5.0 Test Browser',
      };

      const result = await service.record(input);

      expect(defaultRepo.create).toHaveBeenCalledWith({
        action: 'auth.login_succeeded',
        entityType: 'User',
        entityId: 'user-uuid-1',
        actorUserId: 'user-uuid-1',
        organizationId: null,
        metadata: { platform: true },
        ipAddress: '192.168.1.100',
        userAgent: 'Mozilla/5.0 Test Browser',
      });
      expect(defaultRepo.save).toHaveBeenCalledOnce();
      expect(result).toMatchObject({
        id: 'mock-audit-id',
        action: 'auth.login_succeeded',
      });
    });

    it('debe mapear el campo userId como actorUserId si se provee', async () => {
      const defaultRepo = createMockRepo();
      const service = new AuditService(defaultRepo);

      const input: RecordAuditEventInput = {
        action: 'auth.login_failed',
        entityType: 'User',
        userId: 'user-from-alias',
        metadata: { reason: 'invalid_credentials', emailHash: 'hash123' },
      };

      await service.record(input);

      expect(defaultRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: 'user-from-alias',
          metadata: { reason: 'invalid_credentials', emailHash: 'hash123' },
        }),
      );
    });

    it('debe utilizar el EntityManager provisto para garantizar atomicidad transaccional', async () => {
      const defaultRepo = createMockRepo();
      const txRepo = createMockRepo();

      const mockManager = {
        getRepository: vi.fn().mockReturnValue(txRepo),
      } as unknown as EntityManager;

      const service = new AuditService(defaultRepo);

      const input: RecordAuditEventInput = {
        action: 'auth.refresh_reused',
        entityType: 'RefreshToken',
        entityId: 'session-uuid',
        organizationId: 'org-uuid',
        metadata: { familyId: 'family-uuid' },
      };

      await service.record(input, mockManager);

      // Debe haber usado mockManager.getRepository y NO el repositorio inyectado
      expect(mockManager.getRepository).toHaveBeenCalledWith(AuditLog);
      expect(txRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.refresh_reused',
          entityType: 'RefreshToken',
          entityId: 'session-uuid',
          organizationId: 'org-uuid',
          metadata: { familyId: 'family-uuid' },
        }),
      );
      expect(txRepo.save).toHaveBeenCalledOnce();
      expect(defaultRepo.create).not.toHaveBeenCalled();
      expect(defaultRepo.save).not.toHaveBeenCalled();
    });

    it('debe lanzar error y no persistir si los metadatos contienen claves prohibidas', async () => {
      const defaultRepo = createMockRepo();
      const service = new AuditService(defaultRepo);

      const inputWithPassword: RecordAuditEventInput = {
        action: 'auth.login_failed',
        entityType: 'User',
        metadata: {
          reason: 'invalid_credentials',
          password: 'plain_password',
        },
      };

      await expect(service.record(inputWithPassword)).rejects.toThrowError(
        /clave prohibida/,
      );

      expect(defaultRepo.create).not.toHaveBeenCalled();
      expect(defaultRepo.save).not.toHaveBeenCalled();
    });
  });
});
