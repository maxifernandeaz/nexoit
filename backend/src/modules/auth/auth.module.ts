import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CsrfGuard } from '../../common/guards/csrf.guard.js';
import { SessionCookieGuard } from '../../common/guards/session-cookie.guard.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { RefreshToken } from '../../database/entities/refresh-token.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordPolicyService } from './password-policy.service.js';
import { SessionService } from './session.service.js';
import { TokenService } from './token.service.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({}),
    TypeOrmModule.forFeature([User, Organization, Membership, RefreshToken]),
    AuditModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    TokenService,
    JwtStrategy,
    PasswordPolicyService,
    SessionService,
    SessionCookieGuard,
    CsrfGuard,
  ],
  exports: [
    AuthService,
    TokenService,
    PassportModule,
    JwtModule,
    PasswordPolicyService,
    SessionService,
  ],
})
export class AuthModule {}
