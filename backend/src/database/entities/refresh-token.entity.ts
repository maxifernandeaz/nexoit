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

@Entity({ name: 'refresh_tokens' })
@Index('idx_refresh_tokens_user_id_revoked_at', ['userId', 'revokedAt'])
@Index('idx_refresh_tokens_family_id_revoked_at', ['familyId', 'revokedAt'])
@Index('idx_refresh_tokens_organization_id_revoked_at', [
  'organizationId',
  'revokedAt',
])
export class RefreshToken {
  @PrimaryColumn({
    name: 'id',
    type: 'uuid',
    default: () => 'gen_random_uuid()',
  })
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'organization_id', type: 'uuid', nullable: true })
  organizationId: string | null;

  @Column({
    name: 'family_id',
    type: 'uuid',
    default: () => 'gen_random_uuid()',
  })
  familyId: string;

  @Column({ name: 'token_hash', type: 'text', unique: true, select: false })
  tokenHash: string;

  @Column({ name: 'expires_at', type: 'timestamptz', precision: 3 })
  expiresAt: Date;

  @Column({
    name: 'revoked_at',
    type: 'timestamptz',
    precision: 3,
    nullable: true,
  })
  revokedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz', precision: 3 })
  createdAt: Date;

  @ManyToOne(() => User, (user) => user.refreshTokens, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @ManyToOne(() => Organization, (organization) => organization.refreshTokens, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'organization_id' })
  organization: Relation<Organization | null>;
}
