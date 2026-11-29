import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Asset } from '../../database/entities/asset.entity.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { TicketComment } from '../../database/entities/ticket-comment.entity.js';
import { Ticket } from '../../database/entities/ticket.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditModule } from '../audit/audit.module.js';
import { TicketsScopeService } from './tickets-scope.service.js';
import { TicketsController } from './tickets.controller.js';
import { TicketsService } from './tickets.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Ticket,
      TicketComment,
      Organization,
      User,
      Membership,
      Asset,
    ]),
    AuditModule,
  ],
  controllers: [TicketsController],
  providers: [TicketsScopeService, TicketsService],
  exports: [TicketsScopeService, TicketsService],
})
export class TicketsModule {}
