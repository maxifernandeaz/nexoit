import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsUUID } from 'class-validator';
import { Role } from '../../../database/entities/enums.js';
import {
  AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE,
  NULL_FIELDS_NOT_ALLOWED_MESSAGE,
  ORGANIZATION_ROLES,
} from '../users.constants.js';

export class UpdateMembershipDto {
  @ApiPropertyOptional({
    description:
      'UUID v4 de la organización objetivo (opcional cuando actúa MSP_ADMIN)',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El organizationId debe ser un UUID v4 válido' })
  organizationId?: string;

  @ApiPropertyOptional({
    description: 'Nuevo rol de la membership dentro de la organización',
    enum: ORGANIZATION_ROLES,
    example: Role.MSP_TECHNICIAN,
  })
  @IsOptional()
  @IsIn(ORGANIZATION_ROLES, {
    message:
      'El rol debe ser MSP_ADMIN, MSP_TECHNICIAN, CLIENT_ADMIN o CLIENT_USER',
  })
  role?: Role;

  @ApiPropertyOptional({
    description: 'Estado activo de la membership',
    example: false,
  })
  @IsOptional()
  @IsBoolean({ message: 'isActive debe ser un valor booleano' })
  isActive?: boolean;
}

/**
 * Valida de forma explícita y segura (sin `any`) que el payload de actualización:
 * 1. No contenga `null` en `role` o `isActive` (rechaza con HTTP 400).
 * 2. Contenga al menos un campo editable (`role` o `isActive` definido) (rechaza `{}` con HTTP 400).
 */
export function validateUpdateMembershipPayload(
  dto: UpdateMembershipDto,
): void {
  const roleValue: unknown = dto.role;
  const isActiveValue: unknown = dto.isActive;

  if (roleValue === null || isActiveValue === null) {
    throw new BadRequestException({
      statusCode: 400,
      message: NULL_FIELDS_NOT_ALLOWED_MESSAGE,
    });
  }

  if (dto.role === undefined && dto.isActive === undefined) {
    throw new BadRequestException({
      statusCode: 400,
      message: AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE,
    });
  }
}
