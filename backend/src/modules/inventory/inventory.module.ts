import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Asset } from '../../database/entities/asset.entity.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditModule } from '../audit/audit.module.js';
import { InventoryController } from './inventory.controller.js';
import { InventoryScopeService } from './inventory-scope.service.js';
import { InventoryService } from './inventory.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Asset, Organization, User, Membership]),
    AuditModule,
  ],
  controllers: [InventoryController],
  providers: [InventoryScopeService, InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
