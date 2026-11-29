import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog } from '../../database/entities/audit-log.entity.js';
import { AuditQueryService } from './audit-query.service.js';
import { AuditScopeService } from './audit-scope.service.js';
import { AuditController } from './audit.controller.js';
import { AuditService } from './audit.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([AuditLog])],
  controllers: [AuditController],
  providers: [AuditService, AuditScopeService, AuditQueryService],
  exports: [AuditService, TypeOrmModule],
})
export class AuditModule {}
