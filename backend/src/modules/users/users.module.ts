import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Asset } from '../../database/entities/asset.entity.js';
import { Invitation } from '../../database/entities/invitation.entity.js';
import { MaintenanceTask } from '../../database/entities/maintenance-task.entity.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { RefreshToken } from '../../database/entities/refresh-token.entity.js';
import { Ticket } from '../../database/entities/ticket.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { InvitationsController } from './invitations.controller.js';
import { InvitationsService } from './invitations.service.js';
import { UserScopeService } from './user-scope.service.js';
import { UserSessionRevocationService } from './user-session-revocation.service.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      Membership,
      Invitation,
      Organization,
      RefreshToken,
      Asset,
      Ticket,
      MaintenanceTask,
    ]),
    AuditModule,
    AuthModule,
  ],
  controllers: [UsersController, InvitationsController],
  providers: [
    UsersService,
    InvitationsService,
    UserScopeService,
    UserSessionRevocationService,
  ],
  exports: [
    UsersService,
    InvitationsService,
    UserScopeService,
    UserSessionRevocationService,
  ],
})
export class UsersModule {}
