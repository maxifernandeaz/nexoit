import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { Organization } from './organization.entity.js';
import { User } from './user.entity.js';

@Entity({ name: 'audit_logs' })
@Index('idx_audit_logs_org_created_id', ['organizationId', 'createdAt', 'id'])
@Index('idx_audit_logs_created_id', ['createdAt', 'id'])
@Index('idx_audit_logs_action_created_id', ['action', 'createdAt', 'id'])
@Index('idx_audit_logs_entity_created_id', [
  'entityType',
  'entityId',
  'createdAt',
  'id',
])
@Index('idx_audit_logs_actor_created_id', ['actorUserId', 'createdAt', 'id'])
export class AuditLog {
  @PrimaryColumn({
    name: 'id',
    type: 'uuid',
    default: () => 'gen_random_uuid()',
  })
  id: string;

  @Column({ name: 'actor_user_id', type: 'uuid', nullable: true })
  actorUserId: string | null;

  @Column({ name: 'organization_id', type: 'uuid', nullable: true })
  organizationId: string | null;

  @Column({ name: 'action', type: 'text' })
  action: string;

  @Column({ name: 'entity_type', type: 'text' })
  entityType: string;

  @Column({ name: 'entity_id', type: 'text', nullable: true })
  entityId: string | null;

  @Column({ name: 'metadata', type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @Column({ name: 'ip_address', type: 'text', nullable: true })
  ipAddress: string | null;

  @Column({ name: 'user_agent', type: 'text', nullable: true })
  userAgent: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz', precision: 3 })
  createdAt: Date;

  @ManyToOne(() => User, (user) => user.auditLogs, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'actor_user_id' })
  actor: Relation<User | null>;

  @ManyToOne(() => Organization, (organization) => organization.auditLogs, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'organization_id' })
  organization: Relation<Organization | null>;
}
