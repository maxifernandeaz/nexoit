import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Asset } from '../../database/entities/asset.entity.js';
import { MaintenanceTask } from '../../database/entities/maintenance-task.entity.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditModule } from '../audit/audit.module.js';
import { MaintenanceScopeService } from './maintenance-scope.service.js';
import { MaintenanceController } from './maintenance.controller.js';
import { MaintenanceService } from './maintenance.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      MaintenanceTask,
      Organization,
      User,
      Membership,
      Asset,
    ]),
    AuditModule,
  ],
  controllers: [MaintenanceController],
  providers: [MaintenanceScopeService, MaintenanceService],
  exports: [MaintenanceScopeService, MaintenanceService],
})
export class MaintenanceModule {}
