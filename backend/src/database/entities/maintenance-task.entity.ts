import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { Asset } from './asset.entity.js';
import {
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
} from './enums.js';
import { Organization } from './organization.entity.js';
import { User } from './user.entity.js';

@Entity({ name: 'maintenance_tasks' })
@Index('uq_maintenance_tasks_msp_id_task_number', ['mspId', 'taskNumber'], {
  unique: true,
})
@Index('uq_maintenance_tasks_msp_id_code', ['mspId', 'code'], { unique: true })
@Index('uq_maintenance_tasks_previous_task_id', ['previousTaskId'], {
  unique: true,
  where: '"previous_task_id" IS NOT NULL',
})
@Index('idx_maintenance_tasks_msp_id_status', ['mspId', 'status'])
@Index('idx_maintenance_tasks_organization_id_status', [
  'organizationId',
  'status',
])
@Index('idx_maintenance_tasks_organization_id_scheduled_at', [
  'organizationId',
  'scheduledAt',
])
@Index('idx_maintenance_tasks_assigned_to_id', ['assignedToId'])
@Index('idx_maintenance_tasks_asset_id', ['assetId'])
export class MaintenanceTask {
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

  @Column({ name: 'task_number', type: 'integer' })
  taskNumber: number;

  @Column({ name: 'code', type: 'text' })
  code: string;

  @Column({ name: 'title', type: 'text' })
  title: string;

  @Column({ name: 'description', type: 'text', nullable: true })
  description: string | null;

  @Column({
    name: 'status',
    type: 'enum',
    enum: MaintenanceStatus,
    enumName: 'maintenance_status',
    default: MaintenanceStatus.SCHEDULED,
  })
  status: MaintenanceStatus;

  @Column({
    name: 'priority',
    type: 'enum',
    enum: MaintenancePriority,
    enumName: 'maintenance_priority',
    default: MaintenancePriority.MEDIUM,
  })
  priority: MaintenancePriority;

  @Column({
    name: 'frequency',
    type: 'enum',
    enum: MaintenanceFrequency,
    enumName: 'maintenance_frequency',
    default: MaintenanceFrequency.NONE,
  })
  frequency: MaintenanceFrequency;

  @Column({ name: 'scheduled_at', type: 'timestamptz', precision: 3 })
  scheduledAt: Date;

  @Column({
    name: 'started_at',
    type: 'timestamptz',
    precision: 3,
    nullable: true,
  })
  startedAt: Date | null;

  @Column({
    name: 'completed_at',
    type: 'timestamptz',
    precision: 3,
    nullable: true,
  })
  completedAt: Date | null;

  @Column({
    name: 'cancelled_at',
    type: 'timestamptz',
    precision: 3,
    nullable: true,
  })
  cancelledAt: Date | null;

  @Column({ name: 'completion_notes', type: 'text', nullable: true })
  completionNotes: string | null;

  @Column({ name: 'cancellation_reason', type: 'text', nullable: true })
  cancellationReason: string | null;

  @Column({ name: 'created_by_user_id', type: 'uuid' })
  createdByUserId: string;

  @Column({ name: 'assigned_to_id', type: 'uuid', nullable: true })
  assignedToId: string | null;

  @Column({ name: 'asset_id', type: 'uuid', nullable: true })
  assetId: string | null;

  @Column({ name: 'previous_task_id', type: 'uuid', nullable: true })
  previousTaskId: string | null;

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

  @ManyToOne(
    () => Organization,
    (organization) => organization.maintenanceTasks,
    {
      onDelete: 'RESTRICT',
    },
  )
  @JoinColumn({ name: 'organization_id' })
  organization: Relation<Organization>;

  @ManyToOne(() => User, (user) => user.createdMaintenanceTasks, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'created_by_user_id' })
  createdBy: Relation<User>;

  @ManyToOne(() => User, (user) => user.assignedMaintenanceTasks, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'assigned_to_id' })
  assignedTo: Relation<User | null>;

  @ManyToOne(() => Asset, (asset) => asset.maintenanceTasks, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'asset_id' })
  asset: Relation<Asset | null>;

  @ManyToOne(() => MaintenanceTask, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'previous_task_id' })
  previousTask: Relation<MaintenanceTask | null>;
}
