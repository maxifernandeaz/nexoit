import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Organization } from '../../database/entities/organization.entity.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { OrganizationAccessGuard } from './guards/organization-access.guard.js';

@Module({
  imports: [TypeOrmModule.forFeature([Organization]), AuditModule, AuthModule],
  providers: [OrganizationAccessGuard],
  exports: [OrganizationAccessGuard],
})
export class OrganizationsModule {}
