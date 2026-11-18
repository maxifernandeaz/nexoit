import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog } from './entities/audit-log.entity.js';
import { Invitation } from './entities/invitation.entity.js';
import { Membership } from './entities/membership.entity.js';
import { Organization } from './entities/organization.entity.js';
import { RefreshToken } from './entities/refresh-token.entity.js';
import { User } from './entities/user.entity.js';
import { Init1794962942375 } from './migrations/1794962942375-Init.js';

@Global()
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        url: config.getOrThrow<string>('DATABASE_URL'),
        schema: 'public',
        entities: [
          User,
          Organization,
          Membership,
          Invitation,
          RefreshToken,
          AuditLog,
        ],
        migrations: [Init1794962942375],
        synchronize: false,
        migrationsRun: false,
        logging: config.get<string>('DB_LOGGING', 'false') === 'true',
        migrationsTableName: 'migrations',
      }),
    }),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
