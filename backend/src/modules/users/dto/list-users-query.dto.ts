import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Role } from '../../../database/entities/enums.js';
import {
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  MAX_LIMIT,
  MAX_SEARCH_LENGTH,
  MIN_LIMIT,
  MIN_SEARCH_LENGTH,
  ORGANIZATION_ROLES,
} from '../users.constants.js';
import { TargetOrganizationQueryDto } from './target-organization-query.dto.js';

export class ListUsersQueryDto extends TargetOrganizationQueryDto {
  @ApiPropertyOptional({
    description: 'Filtro por rol de la membership',
    enum: ORGANIZATION_ROLES,
    example: Role.CLIENT_USER,
  })
  @IsOptional()
  @IsIn(ORGANIZATION_ROLES, {
    message:
      'El rol debe ser MSP_ADMIN, MSP_TECHNICIAN, CLIENT_ADMIN o CLIENT_USER',
  })
  role?: Role;

  @ApiPropertyOptional({
    description: 'Filtro por estado activo de la membership',
    example: true,
  })
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === true) {
      return true;
    }
    if (value === 'false' || value === false) {
      return false;
    }
    if (value === '' || value === undefined) {
      return undefined;
    }
    return value;
  })
  @IsOptional()
  @IsBoolean({ message: 'isActive debe ser un valor booleano' })
  isActive?: boolean;

  @ApiPropertyOptional({
    description: 'Término de búsqueda sobre nombre completo o email',
    minLength: MIN_SEARCH_LENGTH,
    maxLength: MAX_SEARCH_LENGTH,
    example: 'ana',
  })
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed === '' ? undefined : trimmed;
    }
    return value;
  })
  @IsOptional()
  @IsString({ message: 'El término de búsqueda debe ser una cadena de texto' })
  @MinLength(MIN_SEARCH_LENGTH, {
    message: `El término de búsqueda debe tener entre ${MIN_SEARCH_LENGTH} y ${MAX_SEARCH_LENGTH} caracteres`,
  })
  @MaxLength(MAX_SEARCH_LENGTH, {
    message: `El término de búsqueda debe tener entre ${MIN_SEARCH_LENGTH} y ${MAX_SEARCH_LENGTH} caracteres`,
  })
  search?: string;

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
