import { ApiProperty } from '@nestjs/swagger';
import {
  OrganizationStatus,
  OrganizationType,
} from '../../../database/entities/enums.js';

export class OrganizationResponseDto {
  @ApiProperty({
    description: 'Identificador único de la organización (UUID v4)',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  id: string;

  @ApiProperty({
    description: 'Nombre de la organización',
    example: 'Acme Soporte',
  })
  name: string;

  @ApiProperty({
    description: 'Slug único de la organización',
    example: 'acme-soporte',
  })
  slug: string;

  @ApiProperty({
    description: 'Tipo de organización',
    enum: OrganizationType,
    example: OrganizationType.MSP,
  })
  type: OrganizationType;

  @ApiProperty({
    description: 'Estado de la organización',
    enum: OrganizationStatus,
    example: OrganizationStatus.ACTIVE,
  })
  status: OrganizationStatus;

  @ApiProperty({
    description:
      'Identificador de la MSP propietaria si es CLIENT, o null si es MSP',
    type: String,
    nullable: true,
    example: null,
  })
  mspId: string | null;

  @ApiProperty({
    description: 'Fecha de creación en formato ISO 8601',
    format: 'date-time',
    example: '2026-11-23T12:00:00.000Z',
  })
  createdAt: string;

  @ApiProperty({
    description: 'Fecha de última actualización en formato ISO 8601',
    format: 'date-time',
    example: '2026-11-23T12:00:00.000Z',
  })
  updatedAt: string;
}
