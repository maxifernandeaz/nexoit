import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthContext } from '../../../common/types/auth-context.js';
import { TokenService } from '../token.service.js';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(private readonly tokenService: TokenService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: tokenService.getSecret(),
      algorithms: ['HS256'],
    });
  }

  validate(payload: unknown): AuthContext {
    const validated = this.tokenService.validatePayload(payload);
    return {
      userId: validated.sub,
      sessionId: null,
      familyId: null,
      orgId: validated.orgId,
      mspId: validated.mspId,
      role: validated.role,
      platformRole: validated.platformRole,
      sessionVersion: validated.ver,
    };
  }
}
