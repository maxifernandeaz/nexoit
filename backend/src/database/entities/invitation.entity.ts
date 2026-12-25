import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { Organization } from './organization.entity.js';
import { User } from './user.entity.js';
import { Role } from './enums.js';

@Entity({ name: 'invitations' })
@Index('idx_invitations_organization_id_email', ['organizationId', 'email'])
@Index('idx_invitations_expires_at', ['expiresAt'])
export class Invitation {
  @PrimaryColumn({
    name: 'id',
    type: 'uuid',
    default: () => 'gen_random_uuid()',
  })
  id: string;

  @Column({ name: 'email', type: 'text' })
  email: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @Column({ name: 'role', type: 'enum', enum: Role, enumName: 'role' })
  role: Role;

  @Column({ name: 'token_hash', type: 'text', unique: true, select: false })
  tokenHash: string;

  @Column({ name: 'invited_by_id', type: 'uuid' })
  invitedById: string;

  @Column({ name: 'expires_at', type: 'timestamptz', precision: 3 })
  expiresAt: Date;

  @Column({
    name: 'accepted_at',
    type: 'timestamptz',
    precision: 3,
    nullable: true,
  })
  acceptedAt: Date | null;

  @Column({
    name: 'revoked_at',
    type: 'timestamptz',
    precision: 3,
    nullable: true,
  })
  revokedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz', precision: 3 })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz', precision: 3 })
  updatedAt: Date;

  @ManyToOne(() => Organization, (organization) => organization.invitations, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'organization_id' })
  organization: Relation<Organization>;

  @ManyToOne(() => User, (user) => user.sentInvitations, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'invited_by_id' })
  invitedBy: Relation<User>;
}
