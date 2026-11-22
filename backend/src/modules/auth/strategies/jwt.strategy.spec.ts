import { describe, expect, it } from 'vitest';
import { Role } from '../../../database/entities/enums.js';
import { TokenService } from '../token.service.js';
import { JwtStrategy } from './jwt.strategy.js';

describe('JwtStrategy', () => {
  it('debe mapear el payload validado al AuthContext correspondiente', () => {
    const mockTokenService = {
      getSecret: () => '12345678901234567890123456789012',
      validatePayload: (p: unknown) => p,
    } as unknown as TokenService;

    const strategy = new JwtStrategy(mockTokenService);

    const payload = {
      sub: 'user-uuid-1',
      orgId: 'org-uuid-1',
      mspId: 'msp-uuid-1',
      role: Role.MSP_ADMIN,
      platformRole: null,
      ver: 3,
      jti: 'jti-1',
      typ: 'access',
      iat: 100,
      exp: 200,
    };

    const authContext = strategy.validate(payload);

    expect(authContext).toEqual({
      userId: 'user-uuid-1',
      sessionId: null,
      familyId: null,
      orgId: 'org-uuid-1',
      mspId: 'msp-uuid-1',
      role: Role.MSP_ADMIN,
      platformRole: null,
      sessionVersion: 3,
    });
  });
});
