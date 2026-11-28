import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsUUID } from 'class-validator';
import { Role } from '../../../database/entities/enums.js';
import { ORGANIZATION_ROLES } from '../users.constants.js';

export class CreateInvitationDto {
  @ApiProperty({
    description: 'Correo electrónico del usuario invitado',
    example: 'nuevo.usuario@acme.com',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'Debe ingresar un correo electrónico válido' })
  email!: string;

  @ApiProperty({
    description: 'Rol asignado dentro de la organización objetivo',
    enum: ORGANIZATION_ROLES,
    example: Role.CLIENT_USER,
  })
  @IsIn(ORGANIZATION_ROLES, {
    message:
      'El rol debe ser MSP_ADMIN, MSP_TECHNICIAN, CLIENT_ADMIN o CLIENT_USER',
  })
  role!: Role;

  @ApiPropertyOptional({
    description:
      'UUID v4 de la organización objetivo (obligatorio para PLATFORM_ADMIN; opcional para MSP_ADMIN)',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El organizationId debe ser un UUID v4 válido' })
  organizationId?: string;
}
