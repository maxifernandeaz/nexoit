import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthThrottlerGuard } from './common/guards/auth-throttler.guard.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { DatabaseModule } from './database/database.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthModule } from './modules/health/health.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true }),
    ThrottlerModule.forRoot({
      errorMessage: 'Demasiadas solicitudes',
      throttlers: [
        {
          name: 'default',
          ttl: 60000,
          limit: 100,
          skipIf: (context) => {
            const handler = context.getHandler?.()?.name;
            return handler === 'login' || handler === 'refresh';
          },
        },
        {
          name: 'loginEmail',
          ttl: 60000,
          limit: 5,
          skipIf: (context) => {
            return context.getHandler?.()?.name !== 'login';
          },
        },
        {
          name: 'loginIp',
          ttl: 60000,
          limit: 20,
          skipIf: (context) => {
            return context.getHandler?.()?.name !== 'login';
          },
        },
        {
          name: 'refresh',
          ttl: 60000,
          limit: 30,
          skipIf: (context) => {
            return context.getHandler?.()?.name !== 'refresh';
          },
        },
      ],
    }),
    DatabaseModule,
    HealthModule,
    AuditModule,
    AuthModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: AuthThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
})
export class AppModule {}
