import { ApiProperty } from '@nestjs/swagger';
import { OrganizationType, Role } from '../../../database/entities/enums.js';
import {
  INVITATION_STATUSES,
  type InvitationStatus,
  ORGANIZATION_ROLES,
} from '../users.constants.js';

export class InvitationResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'usuario@acme.com' })
  email!: string;

  @ApiProperty({ format: 'uuid' })
  organizationId!: string;

  @ApiProperty({ enum: ORGANIZATION_ROLES, example: Role.CLIENT_USER })
  role!: Role;

  @ApiProperty({ format: 'uuid' })
  invitedById!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ format: 'date-time', nullable: true })
  acceptedAt!: string | null;

  @ApiProperty({ format: 'date-time', nullable: true })
  revokedAt!: string | null;

  @ApiProperty({ enum: INVITATION_STATUSES, example: 'PENDING' })
  status!: InvitationStatus;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class CreateInvitationResponseDto extends InvitationResponseDto {
  @ApiProperty({
    description:
      'Token de invitación en claro (retornado una única vez al crear)',
    example: 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE',
  })
  invitationToken!: string;
}

export class InvitationPreviewResponseDto {
  @ApiProperty({ example: 'usuario@acme.com' })
  email!: string;

  @ApiProperty({ format: 'uuid' })
  organizationId!: string;

  @ApiProperty({ example: 'Acme Corp' })
  organizationName!: string;

  @ApiProperty({ enum: OrganizationType, example: OrganizationType.CLIENT })
  organizationType!: OrganizationType;

  @ApiProperty({ enum: ORGANIZATION_ROLES, example: Role.CLIENT_USER })
  role!: Role;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ example: false })
  existingUser!: boolean;
}

export class InvitationListMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 1 })
  total!: number;

  @ApiProperty({ example: 1 })
  totalPages!: number;
}

export class InvitationListResponseDto {
  @ApiProperty({ type: [InvitationResponseDto] })
  items!: InvitationResponseDto[];

  @ApiProperty({ type: InvitationListMetaDto })
  meta!: InvitationListMetaDto;
}
