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
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../../../database/entities/enums.js';
import {
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  MAX_LIMIT,
  MAX_SEARCH_LENGTH,
  MIN_LIMIT,
  MIN_SEARCH_LENGTH,
  UNASSIGNED_AND_ASSIGNED_TO_MUTUALLY_EXCLUSIVE_MESSAGE,
} from '../tickets.constants.js';
import {
  parseStrictBoolean,
  trimSearchToUndefined,
} from './ticket-dto.transforms.js';

export class ListTicketsQueryDto {
  @ApiPropertyOptional({
    description: 'Filtrar por UUID v4 de la organización cliente',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El organizationId debe ser un UUID v4 válido' })
  organizationId?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por estado del ticket',
    enum: TicketStatus,
    example: TicketStatus.OPEN,
  })
  @IsOptional()
  @IsEnum(TicketStatus, { message: 'El estado del ticket es inválido' })
  status?: TicketStatus;

  @ApiPropertyOptional({
    description: 'Filtrar por prioridad del ticket',
    enum: TicketPriority,
    example: TicketPriority.HIGH,
  })
  @IsOptional()
  @IsEnum(TicketPriority, { message: 'La prioridad del ticket es inválida' })
  priority?: TicketPriority;

  @ApiPropertyOptional({
    description: 'Filtrar por categoría del ticket',
    enum: TicketCategory,
    example: TicketCategory.HARDWARE,
  })
  @IsOptional()
  @IsEnum(TicketCategory, { message: 'La categoría del ticket es inválida' })
  category?: TicketCategory;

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
      'Filtrar tickets sin técnico asignado (true) o con técnico asignado (false). Mutuamente excluyente con assignedToId.',
    example: true,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => parseStrictBoolean(value))
  @IsBoolean({
    message: 'unassigned debe ser un valor booleano (true o false)',
  })
  unassigned?: boolean;

  @ApiPropertyOptional({
    description: 'Filtrar por UUID v4 del usuario solicitante',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El requesterId debe ser un UUID v4 válido' })
  requesterId?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por UUID v4 del activo vinculado',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El assetId debe ser un UUID v4 válido' })
  assetId?: string;

  @ApiPropertyOptional({
    description: 'Término de búsqueda sobre code, title y description',
    minLength: MIN_SEARCH_LENGTH,
    maxLength: MAX_SEARCH_LENGTH,
    example: 'TKT-0001',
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

export function validateListTicketsQuery(query: ListTicketsQueryDto): void {
  if (query.unassigned !== undefined && query.assignedToId !== undefined) {
    throw new BadRequestException({
      statusCode: 400,
      message: UNASSIGNED_AND_ASSIGNED_TO_MUTUALLY_EXCLUSIVE_MESSAGE,
    });
  }
}
