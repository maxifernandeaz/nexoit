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
import { AssetCategory, AssetStatus } from './enums.js';
import { MaintenanceTask } from './maintenance-task.entity.js';
import { Organization } from './organization.entity.js';
import { Ticket } from './ticket.entity.js';
import { User } from './user.entity.js';

export type AssetSpecificationValue = string | number | boolean | null;
export type AssetSpecifications = Record<string, AssetSpecificationValue>;

@Entity({ name: 'assets' })
@Index('idx_assets_organization_id', ['organizationId'])
@Index('idx_assets_assigned_user_id', ['assignedUserId'])
@Index('idx_assets_organization_id_status', ['organizationId', 'status'])
@Index('idx_assets_organization_id_category', ['organizationId', 'category'])
@Index('idx_assets_organization_id_created_at', ['organizationId', 'createdAt'])
export class Asset {
  @PrimaryColumn({
    name: 'id',
    type: 'uuid',
    default: () => 'gen_random_uuid()',
  })
  id: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @Column({ name: 'assigned_user_id', type: 'uuid', nullable: true })
  assignedUserId: string | null;

  @Column({ name: 'name', type: 'text' })
  name: string;

  @Column({ name: 'asset_tag', type: 'text', nullable: true })
  assetTag: string | null;

  @Column({
    name: 'category',
    type: 'enum',
    enum: AssetCategory,
    enumName: 'asset_category',
  })
  category: AssetCategory;

  @Column({
    name: 'status',
    type: 'enum',
    enum: AssetStatus,
    enumName: 'asset_status',
    default: AssetStatus.ACTIVE,
  })
  status: AssetStatus;

  @Column({ name: 'brand', type: 'text', nullable: true })
  brand: string | null;

  @Column({ name: 'model', type: 'text', nullable: true })
  model: string | null;

  @Column({ name: 'serial_number', type: 'text', nullable: true })
  serialNumber: string | null;

  @Column({ name: 'location', type: 'text', nullable: true })
  location: string | null;

  @Column({ name: 'notes', type: 'text', nullable: true })
  notes: string | null;

  @Column({ name: 'specifications', type: 'jsonb', nullable: true })
  specifications: AssetSpecifications | null;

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

  @ManyToOne(() => Organization, (organization) => organization.assets, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'organization_id' })
  organization: Relation<Organization>;

  @ManyToOne(() => User, (user) => user.assignedAssets, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'assigned_user_id' })
  assignedUser: Relation<User | null>;

  @OneToMany(() => Ticket, (ticket) => ticket.asset)
  tickets: Relation<Ticket[]>;

  @OneToMany(() => MaintenanceTask, (maintenanceTask) => maintenanceTask.asset)
  maintenanceTasks: Relation<MaintenanceTask[]>;
}
