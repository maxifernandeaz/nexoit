import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AssetCategory,
  AssetStatus,
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
  OrganizationStatus,
} from '../../../database/entities/enums.js';

export class MaintenanceOrganizationSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Acme Corp' })
  name!: string;

  @ApiProperty({ example: 'acme-corp' })
  slug!: string;

  @ApiProperty({ enum: OrganizationStatus, example: OrganizationStatus.ACTIVE })
  status!: OrganizationStatus;
}

export class MaintenanceUserSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ana Pérez' })
  fullName!: string;
}

export class MaintenanceAssetSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Servidor Dell PowerEdge R750' })
  name!: string;

  @ApiPropertyOptional({ example: 'SRV-001', nullable: true, type: String })
  assetTag!: string | null;

  @ApiProperty({ enum: AssetCategory, example: AssetCategory.SERVER })
  category!: AssetCategory;

  @ApiProperty({ enum: AssetStatus, example: AssetStatus.ACTIVE })
  status!: AssetStatus;
}

export class MaintenanceTaskResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  organizationId!: string;

  @ApiProperty({ type: () => MaintenanceOrganizationSummaryDto })
  organization!: MaintenanceOrganizationSummaryDto;

  @ApiProperty({ example: 1 })
  taskNumber!: number;

  @ApiProperty({ example: 'MNT-0001' })
  code!: string;

  @ApiProperty({ example: 'Mantenimiento mensual de servidor de archivos' })
  title!: string;

  @ApiPropertyOptional({
    example: 'Revisión de estado SMART de discos y limpieza de filtros.',
    nullable: true,
    type: String,
  })
  description!: string | null;

  @ApiProperty({
    enum: MaintenanceStatus,
    example: MaintenanceStatus.SCHEDULED,
  })
  status!: MaintenanceStatus;

  @ApiProperty({
    enum: MaintenancePriority,
    example: MaintenancePriority.MEDIUM,
  })
  priority!: MaintenancePriority;

  @ApiProperty({
    enum: MaintenanceFrequency,
    example: MaintenanceFrequency.MONTHLY,
  })
  frequency!: MaintenanceFrequency;

  @ApiProperty({ example: '2026-12-01T14:00:00.000Z' })
  scheduledAt!: string;

  @ApiPropertyOptional({
    example: '2026-12-01T14:05:00.000Z',
    nullable: true,
    type: String,
  })
  startedAt!: string | null;

  @ApiPropertyOptional({
    example: '2026-12-01T15:00:00.000Z',
    nullable: true,
    type: String,
  })
  completedAt!: string | null;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    type: String,
  })
  cancelledAt!: string | null;

  @ApiPropertyOptional({
    example: 'Discos verificados sin sectores reasignados.',
    nullable: true,
    type: String,
  })
  completionNotes!: string | null;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    type: String,
  })
  cancellationReason!: string | null;

  @ApiProperty({ example: false })
  isOverdue!: boolean;

  @ApiProperty({ format: 'uuid' })
  createdByUserId!: string;

  @ApiProperty({ type: () => MaintenanceUserSummaryDto })
  createdBy!: MaintenanceUserSummaryDto;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String })
  assignedToId!: string | null;

  @ApiPropertyOptional({
    type: () => MaintenanceUserSummaryDto,
    nullable: true,
  })
  assignedTo!: MaintenanceUserSummaryDto | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String })
  assetId!: string | null;

  @ApiPropertyOptional({
    type: () => MaintenanceAssetSummaryDto,
    nullable: true,
  })
  asset!: MaintenanceAssetSummaryDto | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String })
  previousTaskId!: string | null;

  @ApiProperty({ example: '2026-11-29T12:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({ example: '2026-11-29T12:00:00.000Z' })
  updatedAt!: string;
}

export class MaintenanceTaskListMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 42 })
  total!: number;

  @ApiProperty({ example: 3 })
  totalPages!: number;
}

export class MaintenanceTaskListResponseDto {
  @ApiProperty({ type: () => [MaintenanceTaskResponseDto] })
  items!: MaintenanceTaskResponseDto[];

  @ApiProperty({ type: () => MaintenanceTaskListMetaDto })
  meta!: MaintenanceTaskListMetaDto;
}
