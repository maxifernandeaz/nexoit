import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Asset } from '../../database/entities/asset.entity.js';
import { MaintenanceTask } from '../../database/entities/maintenance-task.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { Ticket } from '../../database/entities/ticket.entity.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { OrganizationAccessGuard } from './guards/organization-access.guard.js';
import { OrganizationSessionRevocationService } from './organization-session-revocation.service.js';
import { OrganizationsController } from './organizations.controller.js';
import { OrganizationsService } from './organizations.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Organization, Asset, Ticket, MaintenanceTask]),
    AuditModule,
    AuthModule,
  ],
  controllers: [OrganizationsController],
  providers: [
    OrganizationAccessGuard,
    OrganizationSessionRevocationService,
    OrganizationsService,
  ],
  exports: [
    OrganizationAccessGuard,
    OrganizationSessionRevocationService,
    OrganizationsService,
  ],
})
export class OrganizationsModule {}
