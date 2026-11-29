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
  ValidateIf,
} from 'class-validator';
import {
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
} from '../../../database/entities/enums.js';
import {
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  INVALID_BOOLEAN_FILTER_MESSAGE,
  MAX_LIMIT,
  MAX_SEARCH_LENGTH,
  MIN_LIMIT,
  MIN_SEARCH_LENGTH,
  UNASSIGNED_AND_ASSIGNED_TO_MUTUALLY_EXCLUSIVE_MESSAGE,
} from '../maintenance.constants.js';
import {
  parseStrictBoolean,
  trimSearchToUndefined,
} from './maintenance-dto.transforms.js';

export class ListMaintenanceTasksQueryDto {
  @ApiPropertyOptional({
    description: 'Filtrar por UUID v4 de la organización cliente',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El organizationId debe ser un UUID v4 válido' })
  organizationId?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por estado de la tarea',
    enum: MaintenanceStatus,
    example: MaintenanceStatus.SCHEDULED,
  })
  @IsOptional()
  @IsEnum(MaintenanceStatus, { message: 'El estado de la tarea es inválido' })
  status?: MaintenanceStatus;

  @ApiPropertyOptional({
    description: 'Filtrar por prioridad de la tarea',
    enum: MaintenancePriority,
    example: MaintenancePriority.HIGH,
  })
  @IsOptional()
  @IsEnum(MaintenancePriority, {
    message: 'La prioridad de la tarea es inválida',
  })
  priority?: MaintenancePriority;

  @ApiPropertyOptional({
    description: 'Filtrar por frecuencia de recurrencia',
    enum: MaintenanceFrequency,
    example: MaintenanceFrequency.MONTHLY,
  })
  @IsOptional()
  @IsEnum(MaintenanceFrequency, {
    message: 'La frecuencia de la tarea es inválida',
  })
  frequency?: MaintenanceFrequency;

  @ApiPropertyOptional({
    description:
      'Filtrar por UUID v4 del técnico MSP asignado (mutuamente excluyente con unassigned)',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El assignedToId debe ser un UUID v4 válido' })
  assignedToId?: string;

  @ApiPropertyOptional({
    description:
      'Filtrar tareas sin técnico asignado (true) o con técnico asignado (false). Mutuamente excluyente con assignedToId.',
    example: true,
    type: Boolean,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => parseStrictBoolean(value))
  @IsBoolean({ message: INVALID_BOOLEAN_FILTER_MESSAGE })
  unassigned?: boolean;

  @ApiPropertyOptional({
    description: 'Filtrar por UUID v4 del activo vinculado',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El assetId debe ser un UUID v4 válido' })
  assetId?: string;

  @ApiPropertyOptional({
    description:
      'Filtrar tareas vencidas (scheduledAt < now AND status IN (SCHEDULED, IN_PROGRESS)) o no vencidas',
    example: false,
    type: Boolean,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => parseStrictBoolean(value))
  @IsBoolean({ message: INVALID_BOOLEAN_FILTER_MESSAGE })
  overdue?: boolean;

  @ApiPropertyOptional({
    description: 'Término de búsqueda sobre code y title',
    minLength: MIN_SEARCH_LENGTH,
    maxLength: MAX_SEARCH_LENGTH,
    example: 'MNT-0001',
  })
  @Transform(({ value }: { value: unknown }) => trimSearchToUndefined(value))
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

export function validateListMaintenanceTasksQuery(
  query: ListMaintenanceTasksQueryDto,
): void {
  if (query.unassigned !== undefined && query.assignedToId !== undefined) {
    throw new BadRequestException({
      statusCode: 400,
      message: UNASSIGNED_AND_ASSIGNED_TO_MUTUALLY_EXCLUSIVE_MESSAGE,
    });
  }
}
