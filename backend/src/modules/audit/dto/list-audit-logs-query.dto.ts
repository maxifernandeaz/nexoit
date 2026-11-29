import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  AUDIT_ACTION_REGEX,
  AUDIT_ENTITY_TYPE_REGEX,
  DATE_RANGE_EXCEEDED_MESSAGE,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  FROM_AFTER_TO_MESSAGE,
  INVALID_PAGINATION_OFFSET_MESSAGE,
  ISO_8601_WITH_TIMEZONE_REGEX,
  MAX_ACTION_LENGTH,
  MAX_DATE_RANGE_MS,
  MAX_ENTITY_ID_LENGTH,
  MAX_ENTITY_TYPE_LENGTH,
  MAX_LIMIT,
  MIN_FILTER_STRING_LENGTH,
  MIN_LIMIT,
  NO_CONTROL_CHARACTERS_REGEX,
} from '../audit.constants.js';

/**
 * Recorta espacios laterales cuando el valor recibido es una cadena de texto,
 * preservando cadenas vacías para que fallen la validación `@MinLength(1)`.
 */
export function trimIfString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export interface ValidatedAuditLogsQuery {
  page: number;
  limit: number;
  offset: number;
  fromDate?: Date;
  toDate?: Date;
}

export class ListAuditLogsQueryDto {
  @ApiPropertyOptional({
    description: 'Filtrar por UUID v4 de la organización',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El organizationId debe ser un UUID v4 válido' })
  organizationId?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por UUID v4 del usuario actor',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El actorUserId debe ser un UUID v4 válido' })
  actorUserId?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por nombre exacto de la acción de auditoría',
    minLength: MIN_FILTER_STRING_LENGTH,
    maxLength: MAX_ACTION_LENGTH,
    example: 'ticket.status_changed',
  })
  @Transform(({ value }: { value: unknown }) => trimIfString(value))
  @IsOptional()
  @IsString({ message: 'El filtro action debe ser una cadena de texto' })
  @MinLength(MIN_FILTER_STRING_LENGTH, {
    message: `El filtro action debe tener entre ${MIN_FILTER_STRING_LENGTH} y ${MAX_ACTION_LENGTH} caracteres`,
  })
  @MaxLength(MAX_ACTION_LENGTH, {
    message: `El filtro action debe tener entre ${MIN_FILTER_STRING_LENGTH} y ${MAX_ACTION_LENGTH} caracteres`,
  })
  @Matches(AUDIT_ACTION_REGEX, {
    message:
      'El filtro action solo puede contener letras, números, puntos, guiones y guiones bajos',
  })
  action?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por tipo exacto de entidad auditada',
    minLength: MIN_FILTER_STRING_LENGTH,
    maxLength: MAX_ENTITY_TYPE_LENGTH,
    example: 'Ticket',
  })
  @Transform(({ value }: { value: unknown }) => trimIfString(value))
  @IsOptional()
  @IsString({ message: 'El filtro entityType debe ser una cadena de texto' })
  @MinLength(MIN_FILTER_STRING_LENGTH, {
    message: `El filtro entityType debe tener entre ${MIN_FILTER_STRING_LENGTH} y ${MAX_ENTITY_TYPE_LENGTH} caracteres`,
  })
  @MaxLength(MAX_ENTITY_TYPE_LENGTH, {
    message: `El filtro entityType debe tener entre ${MIN_FILTER_STRING_LENGTH} y ${MAX_ENTITY_TYPE_LENGTH} caracteres`,
  })
  @Matches(AUDIT_ENTITY_TYPE_REGEX, {
    message:
      'El filtro entityType solo puede contener letras, números, puntos, guiones y guiones bajos',
  })
  entityType?: string;

  @ApiPropertyOptional({
    description: 'Filtrar por identificador exacto de la entidad auditada',
    minLength: MIN_FILTER_STRING_LENGTH,
    maxLength: MAX_ENTITY_ID_LENGTH,
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @Transform(({ value }: { value: unknown }) => trimIfString(value))
  @IsOptional()
  @IsString({ message: 'El filtro entityId debe ser una cadena de texto' })
  @MinLength(MIN_FILTER_STRING_LENGTH, {
    message: `El filtro entityId debe tener entre ${MIN_FILTER_STRING_LENGTH} y ${MAX_ENTITY_ID_LENGTH} caracteres`,
  })
  @MaxLength(MAX_ENTITY_ID_LENGTH, {
    message: `El filtro entityId debe tener entre ${MIN_FILTER_STRING_LENGTH} y ${MAX_ENTITY_ID_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_REGEX, {
    message: 'El filtro entityId no puede contener caracteres de control',
  })
  entityId?: string;

  @ApiPropertyOptional({
    description:
      'Fecha y hora inicial inclusiva en formato ISO 8601 completo con zona horaria (Z o ±HH:MM)',
    format: 'date-time',
    example: '2026-11-01T00:00:00.000Z',
  })
  @IsOptional()
  @IsString({ message: "La fecha inicial 'from' debe ser una cadena de texto" })
  @IsISO8601(
    { strict: true, strictSeparator: true },
    { message: "La fecha inicial 'from' debe ser una fecha ISO 8601 válida" },
  )
  @Matches(ISO_8601_WITH_TIMEZONE_REGEX, {
    message:
      "La fecha inicial 'from' debe incluir hora y zona horaria explícita (Z o ±HH:MM)",
  })
  from?: string;

  @ApiPropertyOptional({
    description:
      'Fecha y hora final inclusiva en formato ISO 8601 completo con zona horaria (Z o ±HH:MM)',
    format: 'date-time',
    example: '2026-11-29T23:59:59.999Z',
  })
  @IsOptional()
  @IsString({ message: "La fecha final 'to' debe ser una cadena de texto" })
  @IsISO8601(
    { strict: true, strictSeparator: true },
    { message: "La fecha final 'to' debe ser una fecha ISO 8601 válida" },
  )
  @Matches(ISO_8601_WITH_TIMEZONE_REGEX, {
    message:
      "La fecha final 'to' debe incluir hora y zona horaria explícita (Z o ±HH:MM)",
  })
  to?: string;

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

/**
 * Valida reglas cruzadas de rango temporal (`from` <= `to` y ventana <= 90 días)
 * y seguridad numérica de `offset = (page - 1) * limit` antes de consultar PostgreSQL.
 */
export function validateListAuditLogsQuery(
  query: ListAuditLogsQueryDto,
): ValidatedAuditLogsQuery {
  const page = query.page ?? DEFAULT_PAGE;
  const limit = query.limit ?? DEFAULT_LIMIT;
  const offset = (page - 1) * limit;

  if (
    !Number.isSafeInteger(page) ||
    !Number.isSafeInteger(limit) ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  ) {
    throw new BadRequestException({
      statusCode: 400,
      message: INVALID_PAGINATION_OFFSET_MESSAGE,
    });
  }

  let fromDate: Date | undefined;
  if (query.from !== undefined) {
    fromDate = new Date(query.from);
    if (Number.isNaN(fromDate.getTime())) {
      throw new BadRequestException({
        statusCode: 400,
        message: "La fecha inicial 'from' debe ser una fecha ISO 8601 válida",
      });
    }
  }

  let toDate: Date | undefined;
  if (query.to !== undefined) {
    toDate = new Date(query.to);
    if (Number.isNaN(toDate.getTime())) {
      throw new BadRequestException({
        statusCode: 400,
        message: "La fecha final 'to' debe ser una fecha ISO 8601 válida",
      });
    }
  }

  if (fromDate && toDate) {
    if (fromDate.getTime() > toDate.getTime()) {
      throw new BadRequestException({
        statusCode: 400,
        message: FROM_AFTER_TO_MESSAGE,
      });
    }
    if (toDate.getTime() - fromDate.getTime() > MAX_DATE_RANGE_MS) {
      throw new BadRequestException({
        statusCode: 400,
        message: DATE_RANGE_EXCEEDED_MESSAGE,
      });
    }
  }

  return {
    page,
    limit,
    offset,
    fromDate,
    toDate,
  };
}
