import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AssetCategory,
  AssetStatus,
  OrganizationStatus,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../../../database/entities/enums.js';

export class TicketOrganizationSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Acme Corp' })
  name!: string;

  @ApiProperty({ example: 'acme-corp' })
  slug!: string;

  @ApiProperty({ enum: OrganizationStatus, example: OrganizationStatus.ACTIVE })
  status!: OrganizationStatus;
}

export class TicketUserSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ana Pérez' })
  fullName!: string;
}

export class TicketAssetSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Laptop Dell Latitude 5540' })
  name!: string;

  @ApiPropertyOptional({ example: 'NB-001', nullable: true, type: String })
  assetTag!: string | null;

  @ApiProperty({ enum: AssetCategory, example: AssetCategory.LAPTOP })
  category!: AssetCategory;

  @ApiProperty({ enum: AssetStatus, example: AssetStatus.ACTIVE })
  status!: AssetStatus;
}

export class TicketResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  organizationId!: string;

  @ApiProperty({ type: () => TicketOrganizationSummaryDto })
  organization!: TicketOrganizationSummaryDto;

  @ApiProperty({ example: 1 })
  ticketNumber!: number;

  @ApiProperty({ example: 'TKT-0001' })
  code!: string;

  @ApiProperty({ example: 'No enciende notebook de gerencia' })
  title!: string;

  @ApiProperty({
    example:
      'El equipo dejó de encender tras una actualización de BIOS esta mañana.',
  })
  description!: string;

  @ApiProperty({ enum: TicketStatus, example: TicketStatus.OPEN })
  status!: TicketStatus;

  @ApiProperty({ enum: TicketPriority, example: TicketPriority.MEDIUM })
  priority!: TicketPriority;

  @ApiProperty({ enum: TicketCategory, example: TicketCategory.HARDWARE })
  category!: TicketCategory;

  @ApiProperty({ format: 'uuid' })
  createdByUserId!: string;

  @ApiProperty({ type: () => TicketUserSummaryDto })
  createdBy!: TicketUserSummaryDto;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String })
  requesterId!: string | null;

  @ApiPropertyOptional({ type: () => TicketUserSummaryDto, nullable: true })
  requester!: TicketUserSummaryDto | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String })
  assignedToId!: string | null;

  @ApiPropertyOptional({ type: () => TicketUserSummaryDto, nullable: true })
  assignedTo!: TicketUserSummaryDto | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String })
  assetId!: string | null;

  @ApiPropertyOptional({ type: () => TicketAssetSummaryDto, nullable: true })
  asset!: TicketAssetSummaryDto | null;

  @ApiPropertyOptional({
    example: '2026-11-28T15:30:00.000Z',
    nullable: true,
    type: String,
  })
  resolvedAt!: string | null;

  @ApiPropertyOptional({
    example: '2026-11-28T16:00:00.000Z',
    nullable: true,
    type: String,
  })
  closedAt!: string | null;

  @ApiProperty({ example: '2026-11-28T12:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({ example: '2026-11-28T12:00:00.000Z' })
  updatedAt!: string;
}

export class TicketListMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 42 })
  total!: number;

  @ApiProperty({ example: 3 })
  totalPages!: number;
}

export class TicketListResponseDto {
  @ApiProperty({ type: () => [TicketResponseDto] })
  items!: TicketResponseDto[];

  @ApiProperty({ type: () => TicketListMetaDto })
  meta!: TicketListMetaDto;
}
