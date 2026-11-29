import { InternalServerErrorException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { AuditLog } from '../../database/entities/audit-log.entity.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import type { Organization } from '../../database/entities/organization.entity.js';
import type { User } from '../../database/entities/user.entity.js';
import {
  isInternalTicketCommentAuditLog,
  maskEmail,
  sanitizeAuditMetadata,
  toAuditLogResponseDto,
  toSafeTotalInt,
} from './audit-rules.js';
import { REDACTED_VALUE } from './audit.constants.js';

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    for (const nested of Object.values(value as Record<string, unknown>)) {
      deepFreeze(nested);
    }
  }
  return value;
}

describe('audit-rules', () => {
  describe('maskEmail', () => {
    it('enmascara correos válidos preservando primer carácter del local-part y dominio', () => {
      expect(maskEmail('juan.perez@acme.com')).toBe('j***@acme.com');
      expect(maskEmail('a@sub.domain.org')).toBe('a***@sub.domain.org');
      expect(maskEmail('álex@empresa.com.ar')).toBe('á***@empresa.com.ar');
    });

    it('devuelve [REDACTED] para valores no string, vacíos o con espacios', () => {
      expect(maskEmail(null)).toBe(REDACTED_VALUE);
      expect(maskEmail(undefined)).toBe(REDACTED_VALUE);
      expect(maskEmail(12345)).toBe(REDACTED_VALUE);
      expect(maskEmail({ email: 'a@b.com' })).toBe(REDACTED_VALUE);
      expect(maskEmail('')).toBe(REDACTED_VALUE);
      expect(maskEmail('   ')).toBe(REDACTED_VALUE);
      expect(maskEmail(' juan@acme.com')).toBe(REDACTED_VALUE);
      expect(maskEmail('juan@acme.com ')).toBe(REDACTED_VALUE);
      expect(maskEmail('juan perez@acme.com')).toBe(REDACTED_VALUE);
    });

    it('devuelve [REDACTED] para múltiples @, sin local-part o dominios malformados', () => {
      expect(maskEmail('sin-arroba.com')).toBe(REDACTED_VALUE);
      expect(maskEmail('a@b@acme.com')).toBe(REDACTED_VALUE);
      expect(maskEmail('@acme.com')).toBe(REDACTED_VALUE);
      expect(maskEmail('juan@')).toBe(REDACTED_VALUE);
      expect(maskEmail('juan@localhost')).toBe(REDACTED_VALUE);
      expect(maskEmail('juan@.com')).toBe(REDACTED_VALUE);
      expect(maskEmail('juan@acme.')).toBe(REDACTED_VALUE);
      expect(maskEmail('juan@acme..com')).toBe(REDACTED_VALUE);
    });
  });

  describe('sanitizeAuditMetadata', () => {
    it('retorna null cuando metadata es null o no es un objeto plano', () => {
      expect(sanitizeAuditMetadata(null, Role.MSP_ADMIN)).toBeNull();
      expect(
        sanitizeAuditMetadata(
          'invalid' as unknown as Record<string, unknown>,
          Role.MSP_ADMIN,
        ),
      ).toBeNull();
      expect(
        sanitizeAuditMetadata(
          ['a'] as unknown as Record<string, unknown>,
          Role.CLIENT_ADMIN,
        ),
      ).toBeNull();
      expect(
        sanitizeAuditMetadata(
          new Date() as unknown as Record<string, unknown>,
          Role.MSP_ADMIN,
        ),
      ).toBeNull();
    });

    it('nunca muta el objeto original ni sus subestructuras anidadas', () => {
      const original = deepFreeze({
        email: 'victima@cliente.com',
        emailHash: 'sha256-hash-123',
        passwordHash: 'should-not-leak',
        nested: {
          Email: 'otro@cliente.com',
          accessToken: 'tok-secret',
          reason: 'manual_cleanup',
        },
        items: [
          {
            EMAIL: 'item@cliente.com',
            cookie: 'sid=123',
            familyId: 'fam-1',
          },
        ],
      });

      const forMsp = sanitizeAuditMetadata(original, Role.MSP_ADMIN);
      const forClient = sanitizeAuditMetadata(original, Role.CLIENT_ADMIN);

      expect(forMsp).not.toBe(original);
      expect(forMsp?.nested).not.toBe(original.nested);
      expect(forMsp?.items).not.toBe(original.items);
      expect(original.email).toBe('victima@cliente.com');
      expect(original.passwordHash).toBe('should-not-leak');
      expect(original.nested.Email).toBe('otro@cliente.com');
      expect(original.items[0]?.EMAIL).toBe('item@cliente.com');

      expect(forMsp).toEqual({
        email: 'v***@cliente.com',
        emailHash: 'sha256-hash-123',
        nested: {
          Email: 'o***@cliente.com',
          reason: 'manual_cleanup',
        },
        items: [
          {
            EMAIL: 'i***@cliente.com',
            familyId: 'fam-1',
          },
        ],
      });

      expect(forClient).toEqual({
        emailHash: 'sha256-hash-123',
        nested: {
          reason: 'manual_cleanup',
        },
        items: [
          {
            familyId: 'fam-1',
          },
        ],
      });
    });

    it('elimina recursivamente claves prohibidas y preserva claves seguras permitidas', () => {
      const metadata = {
        emailHash: 'hash-safe',
        familyId: 'fam-uuid',
        attemptedOrganizationId: 'org-uuid',
        fromOrganizationId: 'from-org-uuid',
        reason: 'cross_tenant_probe',
        platform: true,
        apiKey: 'secret-key',
        authorization: 'Bearer xyz',
        nested: {
          bearerToken: 'abc',
          client_secret: 'shh',
          credentials: 'hidden',
          events: [{ password: '123', ok: true }],
        },
      };

      const sanitized = sanitizeAuditMetadata(metadata, Role.MSP_ADMIN);

      expect(sanitized).toEqual({
        emailHash: 'hash-safe',
        familyId: 'fam-uuid',
        attemptedOrganizationId: 'org-uuid',
        fromOrganizationId: 'from-org-uuid',
        reason: 'cross_tenant_probe',
        platform: true,
        nested: {
          events: [{ ok: true }],
        },
      });
    });
  });

  describe('toSafeTotalInt', () => {
    it('acepta enteros no negativos y strings numéricos seguros', () => {
      expect(toSafeTotalInt(0)).toBe(0);
      expect(toSafeTotalInt(-0)).toBe(0);
      expect(toSafeTotalInt(42)).toBe(42);
      expect(toSafeTotalInt('0')).toBe(0);
      expect(toSafeTotalInt('12345')).toBe(12345);
      expect(toSafeTotalInt(String(Number.MAX_SAFE_INTEGER))).toBe(
        Number.MAX_SAFE_INTEGER,
      );
    });

    it('rechaza valores negativos, decimales, strings inválidos o fuera de rango seguro', () => {
      for (const badValue of [
        -1,
        1.5,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.MAX_SAFE_INTEGER + 1,
        '-1',
        '1.5',
        '',
        ' 10 ',
        'abc',
        String(Number.MAX_SAFE_INTEGER + 1),
        null,
        undefined,
        {},
      ]) {
        expect(() => toSafeTotalInt(badValue)).toThrow(
          InternalServerErrorException,
        );
      }
    });
  });

  describe('isInternalTicketCommentAuditLog', () => {
    it('identifica únicamente ticket.comment_added con metadata.isInternal === true', () => {
      expect(
        isInternalTicketCommentAuditLog({
          action: 'ticket.comment_added',
          metadata: { code: 'TKT-0001', commentId: 'c1', isInternal: true },
        }),
      ).toBe(true);

      expect(
        isInternalTicketCommentAuditLog({
          action: 'ticket.comment_added',
          metadata: { code: 'TKT-0001', commentId: 'c1', isInternal: false },
        }),
      ).toBe(false);

      expect(
        isInternalTicketCommentAuditLog({
          action: 'ticket.updated',
          metadata: { isInternal: true },
        }),
      ).toBe(false);

      expect(
        isInternalTicketCommentAuditLog({
          action: 'ticket.comment_added',
          metadata: null,
        }),
      ).toBe(false);
    });
  });

  describe('toAuditLogResponseDto', () => {
    const baseDate = new Date('2026-11-29T12:30:00.000Z');

    function buildRow(overrides?: Partial<AuditLog>): AuditLog {
      return {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        actorUserId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        organizationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        action: 'user.deleted',
        entityType: 'User',
        entityId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        metadata: {
          email: 'deleted@client.test',
          emailHash: 'hash-deleted',
          sessionVersion: 3,
        },
        ipAddress: '203.0.113.10',
        userAgent: 'Mozilla/5.0',
        createdAt: baseDate,
        actor: {
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          fullName: 'Admin Histórico',
          deletedAt: new Date('2026-11-28T10:00:00.000Z'),
        } as User,
        organization: {
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          name: 'Cliente Baja',
          slug: 'cliente-baja',
          type: OrganizationType.CLIENT,
          status: OrganizationStatus.SUSPENDED,
          deletedAt: new Date('2026-11-28T11:00:00.000Z'),
        } as Organization,
        ...overrides,
      } as AuditLog;
    }

    it('expone ipAddress/userAgent y enmascara metadata.email para MSP_ADMIN preservando isDeleted', () => {
      const dto = toAuditLogResponseDto(buildRow(), Role.MSP_ADMIN);

      expect(dto).toEqual({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        action: 'user.deleted',
        entityType: 'User',
        entityId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        actorUserId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        actor: {
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          fullName: 'Admin Histórico',
          isDeleted: true,
        },
        organizationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        organization: {
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          name: 'Cliente Baja',
          slug: 'cliente-baja',
          type: OrganizationType.CLIENT,
          status: OrganizationStatus.SUSPENDED,
          isDeleted: true,
        },
        metadata: {
          email: 'd***@client.test',
          emailHash: 'hash-deleted',
          sessionVersion: 3,
        },
        ipAddress: '203.0.113.10',
        userAgent: 'Mozilla/5.0',
        createdAt: '2026-11-29T12:30:00.000Z',
      });
    });

    it('fuerza ipAddress/userAgent en null y omite metadata.email para CLIENT_ADMIN', () => {
      const row = buildRow({
        actorUserId: null,
        actor: null,
        organization: {
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          name: 'Cliente Activo',
          slug: 'cliente-activo',
          type: OrganizationType.CLIENT,
          status: OrganizationStatus.ACTIVE,
          deletedAt: null,
        } as Organization,
      });

      const dto = toAuditLogResponseDto(row, Role.CLIENT_ADMIN);

      expect(dto.actor).toBeNull();
      expect(dto.actorUserId).toBeNull();
      expect(dto.organization?.isDeleted).toBe(false);
      expect(dto.ipAddress).toBeNull();
      expect(dto.userAgent).toBeNull();
      expect(dto.metadata).toEqual({
        emailHash: 'hash-deleted',
        sessionVersion: 3,
      });
    });

    it('lanza InternalServerErrorException si organizationId es null', () => {
      expect(() =>
        toAuditLogResponseDto(
          buildRow({ organizationId: null }),
          Role.MSP_ADMIN,
        ),
      ).toThrow(InternalServerErrorException);
    });
  });
});
