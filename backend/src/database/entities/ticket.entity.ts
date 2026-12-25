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
import { TicketCategory, TicketPriority, TicketStatus } from './enums.js';
import { Organization } from './organization.entity.js';
import { TicketComment } from './ticket-comment.entity.js';
import { User } from './user.entity.js';

@Entity({ name: 'tickets' })
@Index('uq_tickets_msp_id_ticket_number', ['mspId', 'ticketNumber'], {
  unique: true,
})
@Index('uq_tickets_msp_id_code', ['mspId', 'code'], { unique: true })
@Index('idx_tickets_msp_id_status', ['mspId', 'status'])
@Index('idx_tickets_organization_id_status', ['organizationId', 'status'])
@Index('idx_tickets_organization_id_created_at', [
  'organizationId',
  'createdAt',
])
@Index('idx_tickets_assigned_to_id', ['assignedToId'])
@Index('idx_tickets_requester_id', ['requesterId'])
@Index('idx_tickets_asset_id', ['assetId'])
export class Ticket {
  @PrimaryColumn({
    name: 'id',
    type: 'uuid',
    default: () => 'gen_random_uuid()',
  })
  id: string;

  @Column({ name: 'msp_id', type: 'uuid' })
  mspId: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @Column({ name: 'ticket_number', type: 'integer' })
  ticketNumber: number;

  @Column({ name: 'code', type: 'text' })
  code: string;

  @Column({ name: 'title', type: 'text' })
  title: string;

  @Column({ name: 'description', type: 'text' })
  description: string;

  @Column({
    name: 'status',
    type: 'enum',
    enum: TicketStatus,
    enumName: 'ticket_status',
    default: TicketStatus.OPEN,
  })
  status: TicketStatus;

  @Column({
    name: 'priority',
    type: 'enum',
    enum: TicketPriority,
    enumName: 'ticket_priority',
    default: TicketPriority.MEDIUM,
  })
  priority: TicketPriority;

  @Column({
    name: 'category',
    type: 'enum',
    enum: TicketCategory,
    enumName: 'ticket_category',
  })
  category: TicketCategory;

  @Column({ name: 'created_by_user_id', type: 'uuid' })
  createdByUserId: string;

  @Column({ name: 'requester_id', type: 'uuid', nullable: true })
  requesterId: string | null;

  @Column({ name: 'assigned_to_id', type: 'uuid', nullable: true })
  assignedToId: string | null;

  @Column({ name: 'asset_id', type: 'uuid', nullable: true })
  assetId: string | null;

  @Column({
    name: 'resolved_at',
    type: 'timestamptz',
    precision: 3,
    nullable: true,
  })
  resolvedAt: Date | null;

  @Column({
    name: 'closed_at',
    type: 'timestamptz',
    precision: 3,
    nullable: true,
  })
  closedAt: Date | null;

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

  @ManyToOne(() => Organization, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'msp_id' })
  msp: Relation<Organization>;

  @ManyToOne(() => Organization, (organization) => organization.tickets, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'organization_id' })
  organization: Relation<Organization>;

  @ManyToOne(() => User, (user) => user.createdTickets, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'created_by_user_id' })
  createdBy: Relation<User>;

  @ManyToOne(() => User, (user) => user.requestedTickets, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'requester_id' })
  requester: Relation<User | null>;

  @ManyToOne(() => User, (user) => user.assignedTickets, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'assigned_to_id' })
  assignedTo: Relation<User | null>;

  @ManyToOne(() => Asset, (asset) => asset.tickets, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'asset_id' })
  asset: Relation<Asset | null>;

  @OneToMany(() => TicketComment, (comment) => comment.ticket)
  comments: Relation<TicketComment[]>;
}
