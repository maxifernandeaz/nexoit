import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { AssetSpecifications } from '../../../database/entities/asset.entity.js';
import {
  AssetCategory,
  AssetStatus,
  OrganizationStatus,
} from '../../../database/entities/enums.js';

export class AssetOrganizationSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Acme Corp' })
  name!: string;

  @ApiProperty({ example: 'acme-corp' })
  slug!: string;

  @ApiProperty({ enum: OrganizationStatus, example: OrganizationStatus.ACTIVE })
  status!: OrganizationStatus;
}

export class AssetAssignedUserSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'ana.perez@acme.com' })
  email!: string;

  @ApiProperty({ example: 'Ana Pérez' })
  fullName!: string;
}

export class AssetResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  organizationId!: string;

  @ApiProperty({ type: () => AssetOrganizationSummaryDto })
  organization!: AssetOrganizationSummaryDto;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String })
  assignedUserId!: string | null;

  @ApiPropertyOptional({
    type: () => AssetAssignedUserSummaryDto,
    nullable: true,
  })
  assignedUser!: AssetAssignedUserSummaryDto | null;

  @ApiProperty({ example: 'Laptop Dell Latitude 5540' })
  name!: string;

  @ApiPropertyOptional({ example: 'NB-001', nullable: true, type: String })
  assetTag!: string | null;

  @ApiProperty({ enum: AssetCategory, example: AssetCategory.LAPTOP })
  category!: AssetCategory;

  @ApiProperty({ enum: AssetStatus, example: AssetStatus.ACTIVE })
  status!: AssetStatus;

  @ApiPropertyOptional({ example: 'Dell', nullable: true, type: String })
  brand!: string | null;

  @ApiPropertyOptional({
    example: 'Latitude 5540',
    nullable: true,
    type: String,
  })
  model!: string | null;

  @ApiPropertyOptional({
    example: 'SN-ABC-12345',
    nullable: true,
    type: String,
  })
  serialNumber!: string | null;

  @ApiPropertyOptional({
    example: 'Oficina Central - Piso 3',
    nullable: true,
    type: String,
  })
  location!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  notes!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: 'object',
    additionalProperties: true,
  })
  specifications!: AssetSpecifications | null;

  @ApiProperty({ example: '2026-11-28T12:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({ example: '2026-11-28T12:00:00.000Z' })
  updatedAt!: string;
}

export class AssetListMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 42 })
  total!: number;

  @ApiProperty({ example: 3 })
  totalPages!: number;
}

export class AssetListResponseDto {
  @ApiProperty({ type: () => [AssetResponseDto] })
  items!: AssetResponseDto[];

  @ApiProperty({ type: () => AssetListMetaDto })
  meta!: AssetListMetaDto;
}
