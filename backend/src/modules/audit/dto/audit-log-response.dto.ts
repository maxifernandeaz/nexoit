import { ApiProperty } from '@nestjs/swagger';
import {
  OrganizationStatus,
  OrganizationType,
} from '../../../database/entities/enums.js';
import type {
  AuditLogActorSummary,
  AuditLogOrganizationSummary,
  AuditLogResponse,
} from '../audit-rules.js';

export class AuditLogActorSummaryDto implements AuditLogActorSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Ana Pérez' })
  fullName!: string;

  @ApiProperty({
    description: 'Indica si el usuario actor tiene baja lógica (deletedAt)',
    example: false,
  })
  isDeleted!: boolean;
}

export class AuditLogOrganizationSummaryDto implements AuditLogOrganizationSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Acme Corp' })
  name!: string;

  @ApiProperty({ example: 'acme-corp' })
  slug!: string;

  @ApiProperty({
    enum: OrganizationType,
    example: OrganizationType.CLIENT,
  })
  type!: OrganizationType;

  @ApiProperty({
    enum: OrganizationStatus,
    example: OrganizationStatus.ACTIVE,
  })
  status!: OrganizationStatus;

  @ApiProperty({
    description: 'Indica si la organización tiene baja lógica (deletedAt)',
    example: false,
  })
  isDeleted!: boolean;
}

export class AuditLogResponseDto implements AuditLogResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'ticket.status_changed' })
  action!: string;

  @ApiProperty({ example: 'Ticket' })
  entityType!: string;

  @ApiProperty({
    nullable: true,
    type: String,
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  entityId!: string | null;

  @ApiProperty({
    format: 'uuid',
    nullable: true,
    type: String,
  })
  actorUserId!: string | null;

  @ApiProperty({
    nullable: true,
    type: () => AuditLogActorSummaryDto,
  })
  actor!: AuditLogActorSummaryDto | null;

  @ApiProperty({ format: 'uuid' })
  organizationId!: string;

  @ApiProperty({
    nullable: true,
    type: () => AuditLogOrganizationSummaryDto,
  })
  organization!: AuditLogOrganizationSummaryDto | null;

  @ApiProperty({
    description:
      'Metadatos del evento sanitizados según el rol del actor autenticado',
    nullable: true,
    type: 'object',
    additionalProperties: true,
    example: { code: 'TKT-0001', from: 'OPEN', to: 'IN_PROGRESS' },
  })
  metadata!: Record<string, unknown> | null;

  @ApiProperty({
    description:
      'Dirección IP del actor (visible para MSP_ADMIN; siempre null para CLIENT_ADMIN)',
    nullable: true,
    type: String,
    example: '192.0.2.10',
  })
  ipAddress!: string | null;

  @ApiProperty({
    description:
      'User-Agent del actor (visible para MSP_ADMIN; siempre null para CLIENT_ADMIN)',
    nullable: true,
    type: String,
    example: 'Mozilla/5.0',
  })
  userAgent!: string | null;

  @ApiProperty({
    description: 'Fecha y hora de registro en formato ISO 8601 UTC',
    format: 'date-time',
    example: '2026-11-29T12:00:00.000Z',
  })
  createdAt!: string;
}

export class AuditLogListMetaDto {
  @ApiProperty({ example: 1, minimum: 1 })
  page!: number;

  @ApiProperty({ example: 20, minimum: 1, maximum: 100 })
  limit!: number;

  @ApiProperty({ example: 42, minimum: 0 })
  total!: number;

  @ApiProperty({ example: 3, minimum: 0 })
  totalPages!: number;
}

export class AuditLogListResponseDto {
  @ApiProperty({ type: () => [AuditLogResponseDto] })
  items!: AuditLogResponseDto[];

  @ApiProperty({ type: () => AuditLogListMetaDto })
  meta!: AuditLogListMetaDto;
}
