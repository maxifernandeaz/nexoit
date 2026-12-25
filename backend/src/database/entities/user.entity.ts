import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  OneToMany,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { Asset } from './asset.entity.js';
import { AuditLog } from './audit-log.entity.js';
import { Invitation } from './invitation.entity.js';
import { MaintenanceTask } from './maintenance-task.entity.js';
import { Membership } from './membership.entity.js';
import { RefreshToken } from './refresh-token.entity.js';
import { TicketComment } from './ticket-comment.entity.js';
import { Ticket } from './ticket.entity.js';
import { Role } from './enums.js';

@Entity({ name: 'users' })
export class User {
  @PrimaryColumn({
    name: 'id',
    type: 'uuid',
    default: () => 'gen_random_uuid()',
  })
  id: string;

  @Column({ name: 'email', type: 'text', unique: true })
  email: string;

  @Column({ name: 'password_hash', type: 'text', select: false })
  passwordHash: string;

  @Column({ name: 'full_name', type: 'text' })
  fullName: string;

  @Column({
    name: 'platform_role',
    type: 'enum',
    enum: Role,
    enumName: 'role',
    nullable: true,
  })
  platformRole: Role | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ name: 'session_version', type: 'integer', default: 0 })
  sessionVersion: number;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    precision: 3,
    nullable: true,
  })
  deletedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz', precision: 3 })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz', precision: 3 })
  updatedAt: Date;

  @OneToMany(() => Membership, (membership) => membership.user)
  memberships: Relation<Membership[]>;

  @OneToMany(() => Invitation, (invitation) => invitation.invitedBy)
  sentInvitations: Relation<Invitation[]>;

  @OneToMany(() => RefreshToken, (refreshToken) => refreshToken.user)
  refreshTokens: Relation<RefreshToken[]>;

  @OneToMany(() => AuditLog, (auditLog) => auditLog.actor)
  auditLogs: Relation<AuditLog[]>;

  @OneToMany(() => Asset, (asset) => asset.assignedUser)
  assignedAssets: Relation<Asset[]>;

  @OneToMany(() => Ticket, (ticket) => ticket.createdBy)
  createdTickets: Relation<Ticket[]>;

  @OneToMany(() => Ticket, (ticket) => ticket.requester)
  requestedTickets: Relation<Ticket[]>;

  @OneToMany(() => Ticket, (ticket) => ticket.assignedTo)
  assignedTickets: Relation<Ticket[]>;

  @OneToMany(() => TicketComment, (comment) => comment.author)
  ticketComments: Relation<TicketComment[]>;

  @OneToMany(
    () => MaintenanceTask,
    (maintenanceTask) => maintenanceTask.createdBy,
  )
  createdMaintenanceTasks: Relation<MaintenanceTask[]>;

  @OneToMany(
    () => MaintenanceTask,
    (maintenanceTask) => maintenanceTask.assignedTo,
  )
  assignedMaintenanceTasks: Relation<MaintenanceTask[]>;
}
