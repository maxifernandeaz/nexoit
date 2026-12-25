import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  AssetCategory,
  AssetStatus,
} from '../../../database/entities/enums.js';
import {
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  MAX_LIMIT,
  MAX_SEARCH_LENGTH,
  MIN_LIMIT,
  MIN_SEARCH_LENGTH,
  UNASSIGNED_AND_ASSIGNED_USER_MUTUALLY_EXCLUSIVE_MESSAGE,
} from '../inventory.constants.js';

export class ListAssetsQueryDto {
  @ApiPropertyOptional({
    description: 'Filtrar por UUID v4 de la organización cliente',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El organizationId debe ser un UUID v4 válido' })
  organizationId?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por categoría del activo',
    enum: AssetCategory,
    example: AssetCategory.LAPTOP,
  })
  @IsOptional()
  @IsEnum(AssetCategory, { message: 'La categoría del activo es inválida' })
  category?: AssetCategory;

  @ApiPropertyOptional({
    description: 'Filtrar por estado del activo',
    enum: AssetStatus,
    example: AssetStatus.ACTIVE,
  })
  @IsOptional()
  @IsEnum(AssetStatus, { message: 'El estado del activo es inválido' })
  status?: AssetStatus;

  @ApiPropertyOptional({
    description:
      'Filtrar por UUID v4 del usuario asignado (mutuamente excluyente con unassigned)',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El assignedUserId debe ser un UUID v4 válido' })
  assignedUserId?: string;

  @ApiPropertyOptional({
    description:
      'Filtrar activos sin usuario asignado (true) o con usuario asignado (false). Mutuamente excluyente con assignedUserId.',
    example: true,
  })
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === true) {
      return true;
    }
    if (value === 'false' || value === false) {
      return false;
    }
    if (value === undefined) {
      return undefined;
    }
    return value;
  })
  @IsOptional()
  @IsBoolean({
    message: 'unassigned debe ser un valor booleano (true o false)',
  })
  unassigned?: boolean;

  @ApiPropertyOptional({
    description:
      'Término de búsqueda sobre nombre, assetTag, serialNumber, brand, model o location',
    minLength: MIN_SEARCH_LENGTH,
    maxLength: MAX_SEARCH_LENGTH,
    example: 'Latitude',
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

export function validateListAssetsQuery(query: ListAssetsQueryDto): void {
  if (query.unassigned !== undefined && query.assignedUserId !== undefined) {
    throw new BadRequestException({
      statusCode: 400,
      message: UNASSIGNED_AND_ASSIGNED_USER_MUTUALLY_EXCLUSIVE_MESSAGE,
    });
  }
}
