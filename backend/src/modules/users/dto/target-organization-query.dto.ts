import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class TargetOrganizationQueryDto {
  @ApiPropertyOptional({
    description:
      'UUID v4 de la organización objetivo (obligatorio para PLATFORM_ADMIN en /api/invitations; opcional para MSP_ADMIN)',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El organizationId debe ser un UUID v4 válido' })
  organizationId?: string;
}
