import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Asset } from '../../database/entities/asset.entity.js';
import { MaintenanceTask } from '../../database/entities/maintenance-task.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { Ticket } from '../../database/entities/ticket.entity.js';
import { AuditModule } from '../audit/audit.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Organization, Asset, Ticket, MaintenanceTask]),
    AuditModule,
  ],
})
export class DashboardModule {}
