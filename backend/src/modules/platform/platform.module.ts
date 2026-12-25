import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../../database/entities/user.entity.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PlatformBootstrapService } from './platform-bootstrap.service.js';

@Module({
  imports: [AuthModule, AuditModule, TypeOrmModule.forFeature([User])],
  providers: [PlatformBootstrapService],
  exports: [PlatformBootstrapService],
})
export class PlatformModule {}
