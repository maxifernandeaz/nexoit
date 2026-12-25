import { describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { DataSource, Repository } from 'typeorm';
import { Role } from '../../database/entities/enums.js';
import { Invitation } from '../../database/entities/invitation.entity.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { PasswordPolicyService } from '../auth/password-policy.service.js';
import { InvitationsService } from './invitations.service.js';
import { UserScopeService } from './user-scope.service.js';

function createService(): InvitationsService {
  return new InvitationsService(
    {} as DataSource,
    { get: vi.fn().mockReturnValue(undefined) } as unknown as ConfigService,
    {} as Repository<Invitation>,
    {} as Repository<User>,
    {} as Repository<Membership>,
    {} as UserScopeService,
    {} as AuditService,
    {} as PasswordPolicyService,
  );
}

describe('InvitationsService (unit)', () => {
  it('computeStatus calcula ACCEPTED, REVOKED, EXPIRED y PENDING correctamente', () => {
    const service = createService();
    const now = new Date('2026-11-27T00:00:00.000Z');
    const base = {
      id: '1',
      email: 'a@b.com',
      organizationId: 'org-1',
      role: Role.CLIENT_USER,
      invitedById: 'user-1',
      createdAt: new Date('2026-11-26T00:00:00.000Z'),
    } as Invitation;

    expect(
      service.computeStatus(
        {
          ...base,
          acceptedAt: new Date('2026-11-26T12:00:00.000Z'),
          revokedAt: null,
          expiresAt: new Date('2026-11-28T00:00:00.000Z'),
        } as Invitation,
        now,
      ),
    ).toBe('ACCEPTED');

    expect(
      service.computeStatus(
        {
          ...base,
          acceptedAt: null,
          revokedAt: new Date('2026-11-26T12:00:00.000Z'),
          expiresAt: new Date('2026-11-28T00:00:00.000Z'),
        } as Invitation,
        now,
      ),
    ).toBe('REVOKED');

    expect(
      service.computeStatus(
        {
          ...base,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: now,
        } as Invitation,
        now,
      ),
    ).toBe('EXPIRED');

    expect(
      service.computeStatus(
        {
          ...base,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: new Date('2026-11-28T00:00:00.000Z'),
        } as Invitation,
        now,
      ),
    ).toBe('PENDING');
  });

  it('hashToken produce un SHA-256 hex determinístico de 64 caracteres', () => {
    const service = createService();
    const hash = service.hashToken(
      'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE',
    );
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(
      service.hashToken('AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE'),
    ).toBe(hash);
  });
});
