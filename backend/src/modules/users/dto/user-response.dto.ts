import { ApiProperty } from '@nestjs/swagger';
import { Role } from '../../../database/entities/enums.js';
import { ORGANIZATION_ROLES } from '../users.constants.js';

export class UserMembershipDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  organizationId!: string;

  @ApiProperty({ enum: ORGANIZATION_ROLES, example: Role.CLIENT_USER })
  role!: Role;

  @ApiProperty({ example: true })
  isActive!: boolean;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class UserMemberResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'ana.garcia@acme.com' })
  email!: string;

  @ApiProperty({ example: 'Ana García' })
  fullName!: string;

  @ApiProperty({ example: true })
  userIsActive!: boolean;

  @ApiProperty({ type: UserMembershipDto })
  membership!: UserMembershipDto;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class UserListMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 1 })
  total!: number;

  @ApiProperty({ example: 1 })
  totalPages!: number;
}

export class UserListResponseDto {
  @ApiProperty({ type: [UserMemberResponseDto] })
  items!: UserMemberResponseDto[];

  @ApiProperty({ type: UserListMetaDto })
  meta!: UserListMetaDto;
}

export class UpdateProfileResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'ana.garcia@acme.com' })
  email!: string;

  @ApiProperty({ example: 'Ana García' })
  fullName!: string;

  @ApiProperty({ enum: Role, nullable: true, example: null })
  platformRole!: Role | null;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}
