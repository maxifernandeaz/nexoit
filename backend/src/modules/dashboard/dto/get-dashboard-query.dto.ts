import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { INVALID_ORGANIZATION_ID_MESSAGE } from '../dashboard.constants.js';

export class GetDashboardQueryDto {
  @ApiPropertyOptional({
    description:
      'UUID v4 de la organización cliente para acotar el resumen operativo',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: INVALID_ORGANIZATION_ID_MESSAGE })
  organizationId?: string;
}
