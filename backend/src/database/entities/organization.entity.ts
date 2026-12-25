import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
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
import { Ticket } from './ticket.entity.js';
import { OrganizationStatus, OrganizationType } from './enums.js';

@Entity({ name: 'organizations' })
@Index('idx_organizations_msp_id', ['mspId'])
@Index('idx_organizations_type_status', ['type', 'status'])
export class Organization {
  @PrimaryColumn({
    name: 'id',
    type: 'uuid',
    default: () => 'gen_random_uuid()',
  })
  id: string;

  @Column({ name: 'name', type: 'text' })
  name: string;

  @Column({ name: 'slug', type: 'text', unique: true })
  slug: string;

  @Column({
    name: 'type',
    type: 'enum',
    enum: OrganizationType,
    enumName: 'organization_type',
  })
  type: OrganizationType;

  @Column({
    name: 'status',
    type: 'enum',
    enum: OrganizationStatus,
    enumName: 'organization_status',
    default: OrganizationStatus.ACTIVE,
  })
  status: OrganizationStatus;

  @Column({ name: 'msp_id', type: 'uuid', nullable: true })
  mspId: string | null;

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

  @ManyToOne(() => Organization, (organization) => organization.clients, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'msp_id' })
  msp: Relation<Organization | null>;

  @OneToMany(() => Organization, (organization) => organization.msp)
  clients: Relation<Organization[]>;

  @OneToMany(() => Membership, (membership) => membership.organization)
  memberships: Relation<Membership[]>;

  @OneToMany(() => Invitation, (invitation) => invitation.organization)
  invitations: Relation<Invitation[]>;

  @OneToMany(() => RefreshToken, (refreshToken) => refreshToken.organization)
  refreshTokens: Relation<RefreshToken[]>;

  @OneToMany(() => AuditLog, (auditLog) => auditLog.organization)
  auditLogs: Relation<AuditLog[]>;

  @OneToMany(() => Asset, (asset) => asset.organization)
  assets: Relation<Asset[]>;

  @OneToMany(() => Ticket, (ticket) => ticket.organization)
  tickets: Relation<Ticket[]>;

  @OneToMany(
    () => MaintenanceTask,
    (maintenanceTask) => maintenanceTask.organization,
  )
  maintenanceTasks: Relation<MaintenanceTask[]>;
}
