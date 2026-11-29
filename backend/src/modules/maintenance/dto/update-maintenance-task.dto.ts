import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
} from '../../../database/entities/enums.js';
import {
  AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE,
  ISO_8601_WITH_TIMEZONE_REGEX,
  MAX_MAINTENANCE_TEXT_LENGTH,
  MAX_MAINTENANCE_TITLE_LENGTH,
  MIN_MAINTENANCE_TEXT_LENGTH,
  MIN_MAINTENANCE_TITLE_LENGTH,
  NON_NULLABLE_UPDATE_MAINTENANCE_FIELDS_MESSAGE,
  NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX,
  NO_CONTROL_CHARACTERS_REGEX,
} from '../maintenance.constants.js';
import {
  trimIfString,
  trimToNullOrValue,
} from './maintenance-dto.transforms.js';

export class UpdateMaintenanceTaskDto {
  @ApiPropertyOptional({
    description: 'Título de la tarea de mantenimiento',
    example: 'Mantenimiento mensual de servidor principal',
    minLength: MIN_MAINTENANCE_TITLE_LENGTH,
    maxLength: MAX_MAINTENANCE_TITLE_LENGTH,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => trimIfString(value))
  @IsString({ message: 'El título debe ser una cadena de texto' })
  @MinLength(MIN_MAINTENANCE_TITLE_LENGTH, {
    message: `El título debe tener entre ${MIN_MAINTENANCE_TITLE_LENGTH} y ${MAX_MAINTENANCE_TITLE_LENGTH} caracteres`,
  })
  @MaxLength(MAX_MAINTENANCE_TITLE_LENGTH, {
    message: `El título debe tener entre ${MIN_MAINTENANCE_TITLE_LENGTH} y ${MAX_MAINTENANCE_TITLE_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_REGEX, {
    message: 'El título no puede contener caracteres de control',
  })
  title?: string;

  @ApiPropertyOptional({
    description: 'Descripción detallada de la tarea (o null para limpiar)',
    minLength: MIN_MAINTENANCE_TEXT_LENGTH,
    maxLength: MAX_MAINTENANCE_TEXT_LENGTH,
    nullable: true,
    type: String,
  })
  @Transform(({ value }: { value: unknown }) => trimToNullOrValue(value))
  @IsOptional()
  @IsString({ message: 'La descripción debe ser una cadena de texto' })
  @MinLength(MIN_MAINTENANCE_TEXT_LENGTH, {
    message: `La descripción debe tener entre ${MIN_MAINTENANCE_TEXT_LENGTH} y ${MAX_MAINTENANCE_TEXT_LENGTH} caracteres`,
  })
  @MaxLength(MAX_MAINTENANCE_TEXT_LENGTH, {
    message: `La descripción debe tener entre ${MIN_MAINTENANCE_TEXT_LENGTH} y ${MAX_MAINTENANCE_TEXT_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX, {
    message: 'La descripción contiene caracteres de control no permitidos',
  })
  description?: string | null;

  @ApiPropertyOptional({
    description: 'Nuevo estado de la tarea',
    enum: MaintenanceStatus,
    example: MaintenanceStatus.IN_PROGRESS,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsEnum(MaintenanceStatus, {
    message: 'El estado de la tarea es inválido',
  })
  status?: MaintenanceStatus;

  @ApiPropertyOptional({
    description: 'Prioridad de la tarea',
    enum: MaintenancePriority,
    example: MaintenancePriority.HIGH,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsEnum(MaintenancePriority, {
    message: 'La prioridad de la tarea es inválida',
  })
  priority?: MaintenancePriority;

  @ApiPropertyOptional({
    description: 'Frecuencia de recurrencia de la tarea',
    enum: MaintenanceFrequency,
    example: MaintenanceFrequency.MONTHLY,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsEnum(MaintenanceFrequency, {
    message: 'La frecuencia de la tarea es inválida',
  })
  frequency?: MaintenanceFrequency;

  @ApiPropertyOptional({
    description:
      'Fecha y hora programada ISO 8601 con zona horaria/offset (solo modificable si el estado resultante es SCHEDULED)',
    example: '2026-12-05T14:00:00.000Z',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString({ message: 'scheduledAt debe ser una cadena de texto ISO 8601' })
  @IsISO8601(
    { strict: true, strictSeparator: true },
    { message: 'scheduledAt debe ser una fecha ISO 8601 válida' },
  )
  @Matches(ISO_8601_WITH_TIMEZONE_REGEX, {
    message: 'scheduledAt debe incluir hora y zona horaria o sufijo UTC (Z)',
  })
  scheduledAt?: string;

  @ApiPropertyOptional({
    description: 'UUID v4 del técnico MSP asignado (o null para desasignar)',
    format: 'uuid',
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsUUID('4', { message: 'El assignedToId debe ser un UUID v4 válido' })
  assignedToId?: string | null;

  @ApiPropertyOptional({
    description: 'UUID v4 del activo vinculado (o null para desvincular)',
    format: 'uuid',
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsUUID('4', { message: 'El assetId debe ser un UUID v4 válido' })
  assetId?: string | null;

  @ApiPropertyOptional({
    description:
      'Notas de cierre (permitidas en no nulo únicamente cuando el estado resultante es COMPLETED)',
    minLength: MIN_MAINTENANCE_TEXT_LENGTH,
    maxLength: MAX_MAINTENANCE_TEXT_LENGTH,
    nullable: true,
    type: String,
  })
  @Transform(({ value }: { value: unknown }) => trimToNullOrValue(value))
  @IsOptional()
  @IsString({ message: 'completionNotes debe ser una cadena de texto' })
  @MinLength(MIN_MAINTENANCE_TEXT_LENGTH, {
    message: `completionNotes debe tener entre ${MIN_MAINTENANCE_TEXT_LENGTH} y ${MAX_MAINTENANCE_TEXT_LENGTH} caracteres`,
  })
  @MaxLength(MAX_MAINTENANCE_TEXT_LENGTH, {
    message: `completionNotes debe tener entre ${MIN_MAINTENANCE_TEXT_LENGTH} y ${MAX_MAINTENANCE_TEXT_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX, {
    message: 'completionNotes contiene caracteres de control no permitidos',
  })
  completionNotes?: string | null;

  @ApiPropertyOptional({
    description:
      'Motivo de cancelación (permitido en no nulo únicamente cuando el estado resultante es CANCELLED)',
    minLength: MIN_MAINTENANCE_TEXT_LENGTH,
    maxLength: MAX_MAINTENANCE_TEXT_LENGTH,
    nullable: true,
    type: String,
  })
  @Transform(({ value }: { value: unknown }) => trimToNullOrValue(value))
  @IsOptional()
  @IsString({ message: 'cancellationReason debe ser una cadena de texto' })
  @MinLength(MIN_MAINTENANCE_TEXT_LENGTH, {
    message: `cancellationReason debe tener entre ${MIN_MAINTENANCE_TEXT_LENGTH} y ${MAX_MAINTENANCE_TEXT_LENGTH} caracteres`,
  })
  @MaxLength(MAX_MAINTENANCE_TEXT_LENGTH, {
    message: `cancellationReason debe tener entre ${MIN_MAINTENANCE_TEXT_LENGTH} y ${MAX_MAINTENANCE_TEXT_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX, {
    message: 'cancellationReason contiene caracteres de control no permitidos',
  })
  cancellationReason?: string | null;
}

/**
 * Valida de forma explícita y segura (sin `any`) que el payload de actualización:
 * 1. No contenga `null` en campos no anulables (`title`, `status`, `priority`, `frequency`, `scheduledAt`).
 * 2. Contenga al menos una propiedad editable presente (rechaza `{}` con HTTP 400).
 */
export function validateUpdateMaintenanceTaskPayload(
  dto: UpdateMaintenanceTaskDto,
): void {
  const titleValue: unknown = dto.title;
  const statusValue: unknown = dto.status;
  const priorityValue: unknown = dto.priority;
  const frequencyValue: unknown = dto.frequency;
  const scheduledAtValue: unknown = dto.scheduledAt;

  if (
    titleValue === null ||
    statusValue === null ||
    priorityValue === null ||
    frequencyValue === null ||
    scheduledAtValue === null
  ) {
    throw new BadRequestException({
      statusCode: 400,
      message: NON_NULLABLE_UPDATE_MAINTENANCE_FIELDS_MESSAGE,
    });
  }

  const hasAnyProperty =
    dto.title !== undefined ||
    dto.description !== undefined ||
    dto.status !== undefined ||
    dto.priority !== undefined ||
    dto.frequency !== undefined ||
    dto.scheduledAt !== undefined ||
    dto.assignedToId !== undefined ||
    dto.assetId !== undefined ||
    dto.completionNotes !== undefined ||
    dto.cancellationReason !== undefined;

  if (!hasAnyProperty) {
    throw new BadRequestException({
      statusCode: 400,
      message: AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE,
    });
  }
}
