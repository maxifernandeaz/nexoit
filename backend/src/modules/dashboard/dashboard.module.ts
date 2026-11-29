import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Asset } from '../../database/entities/asset.entity.js';
import { MaintenanceTask } from '../../database/entities/maintenance-task.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { Ticket } from '../../database/entities/ticket.entity.js';
import { AuditModule } from '../audit/audit.module.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardScopeService } from './dashboard-scope.service.js';
import { DashboardService } from './dashboard.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Organization, Asset, Ticket, MaintenanceTask]),
    AuditModule,
  ],
  controllers: [DashboardController],
  providers: [DashboardScopeService, DashboardService],
  exports: [DashboardScopeService, DashboardService],
})
export class DashboardModule {}
