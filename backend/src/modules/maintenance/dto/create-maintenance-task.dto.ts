import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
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
} from '../../../database/entities/enums.js';
import {
  ISO_8601_WITH_TIMEZONE_REGEX,
  MAX_MAINTENANCE_TEXT_LENGTH,
  MAX_MAINTENANCE_TITLE_LENGTH,
  MIN_MAINTENANCE_TEXT_LENGTH,
  MIN_MAINTENANCE_TITLE_LENGTH,
  NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX,
  NO_CONTROL_CHARACTERS_REGEX,
} from '../maintenance.constants.js';
import {
  trimIfString,
  trimToNullOrValue,
} from './maintenance-dto.transforms.js';

export class CreateMaintenanceTaskDto {
  @ApiPropertyOptional({
    description:
      'UUID v4 de la organización cliente (obligatorio en sesión MSP; en sesión CLIENT de MSP se omite o debe coincidir con auth.orgId)',
    format: 'uuid',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsUUID('4', { message: 'El organizationId debe ser un UUID v4 válido' })
  organizationId?: string;

  @ApiProperty({
    description: 'Título de la tarea de mantenimiento preventivo',
    example: 'Mantenimiento mensual de servidor de archivos',
    minLength: MIN_MAINTENANCE_TITLE_LENGTH,
    maxLength: MAX_MAINTENANCE_TITLE_LENGTH,
  })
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
  title!: string;

  @ApiPropertyOptional({
    description: 'Descripción detallada de las actividades preventivas',
    example: 'Revisión de estado SMART de discos y limpieza de filtros.',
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
    description: 'Prioridad de la tarea (por defecto MEDIUM)',
    enum: MaintenancePriority,
    default: MaintenancePriority.MEDIUM,
    example: MaintenancePriority.MEDIUM,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsEnum(MaintenancePriority, {
    message: 'La prioridad de la tarea es inválida',
  })
  priority?: MaintenancePriority;

  @ApiPropertyOptional({
    description: 'Frecuencia de recurrencia de la tarea (por defecto NONE)',
    enum: MaintenanceFrequency,
    default: MaintenanceFrequency.NONE,
    example: MaintenanceFrequency.MONTHLY,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsEnum(MaintenanceFrequency, {
    message: 'La frecuencia de la tarea es inválida',
  })
  frequency?: MaintenanceFrequency;

  @ApiProperty({
    description:
      'Fecha y hora programada en formato ISO 8601 estricto con zona horaria/offset o UTC explícito',
    example: '2026-12-01T14:00:00.000Z',
  })
  @IsString({ message: 'scheduledAt debe ser una cadena de texto ISO 8601' })
  @IsISO8601(
    { strict: true, strictSeparator: true },
    { message: 'scheduledAt debe ser una fecha ISO 8601 válida' },
  )
  @Matches(ISO_8601_WITH_TIMEZONE_REGEX, {
    message: 'scheduledAt debe incluir hora y zona horaria o sufijo UTC (Z)',
  })
  scheduledAt!: string;

  @ApiPropertyOptional({
    description: 'UUID v4 del técnico MSP asignado (o null)',
    format: 'uuid',
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsUUID('4', { message: 'El assignedToId debe ser un UUID v4 válido' })
  assignedToId?: string | null;

  @ApiPropertyOptional({
    description: 'UUID v4 del activo vinculado de la misma cliente (o null)',
    format: 'uuid',
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsUUID('4', { message: 'El assetId debe ser un UUID v4 válido' })
  assetId?: string | null;
}
