import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuditModule } from '../audit/audit.module.js';
import { PasswordPolicyService } from './password-policy.service.js';
import { TokenService } from './token.service.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({}),
    AuditModule,
  ],
  providers: [TokenService, JwtStrategy, PasswordPolicyService],
  exports: [TokenService, PassportModule, JwtModule, PasswordPolicyService],
})
export class AuthModule {}
