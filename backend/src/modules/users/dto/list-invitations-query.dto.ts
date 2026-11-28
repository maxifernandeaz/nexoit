import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import {
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  INVITATION_STATUSES,
  type InvitationStatus,
  MAX_LIMIT,
  MIN_LIMIT,
} from '../users.constants.js';
import { TargetOrganizationQueryDto } from './target-organization-query.dto.js';

export class ListInvitationsQueryDto extends TargetOrganizationQueryDto {
  @ApiPropertyOptional({
    description: 'Filtro por estado calculado de la invitación',
    enum: INVITATION_STATUSES,
    example: 'PENDING',
  })
  @IsOptional()
  @IsIn(INVITATION_STATUSES, {
    message: 'El estado debe ser PENDING, ACCEPTED, REVOKED o EXPIRED',
  })
  status?: InvitationStatus;

  @ApiPropertyOptional({
    description: 'Número de página',
    default: DEFAULT_PAGE,
    minimum: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'La página debe ser un número entero' })
  @Min(1, { message: 'La página mínima es 1' })
  page?: number = DEFAULT_PAGE;

  @ApiPropertyOptional({
    description: 'Cantidad de elementos por página',
    default: DEFAULT_LIMIT,
    minimum: MIN_LIMIT,
    maximum: MAX_LIMIT,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El límite debe ser un número entero' })
  @Min(MIN_LIMIT, { message: `El límite mínimo es ${MIN_LIMIT}` })
  @Max(MAX_LIMIT, { message: `El límite máximo es ${MAX_LIMIT}` })
  limit?: number = DEFAULT_LIMIT;
}
