import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  TicketCategory,
  TicketPriority,
} from '../../../database/entities/enums.js';
import {
  MAX_TICKET_DESCRIPTION_LENGTH,
  MAX_TICKET_TITLE_LENGTH,
  MIN_TICKET_DESCRIPTION_LENGTH,
  MIN_TICKET_TITLE_LENGTH,
  NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX,
  NO_CONTROL_CHARACTERS_REGEX,
} from '../tickets.constants.js';
import { trimIfString } from './ticket-dto.transforms.js';

export class CreateTicketDto {
  @ApiPropertyOptional({
    description:
      'UUID v4 de la organización cliente (obligatorio en sesión MSP; en sesión CLIENT se omite o debe coincidir con auth.orgId)',
    format: 'uuid',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsUUID('4', { message: 'El organizationId debe ser un UUID v4 válido' })
  organizationId?: string;

  @ApiProperty({
    description: 'Título resumido del ticket',
    example: 'No enciende notebook de gerencia',
    minLength: MIN_TICKET_TITLE_LENGTH,
    maxLength: MAX_TICKET_TITLE_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) => trimIfString(value))
  @IsString({ message: 'El título debe ser una cadena de texto' })
  @MinLength(MIN_TICKET_TITLE_LENGTH, {
    message: `El título debe tener entre ${MIN_TICKET_TITLE_LENGTH} y ${MAX_TICKET_TITLE_LENGTH} caracteres`,
  })
  @MaxLength(MAX_TICKET_TITLE_LENGTH, {
    message: `El título debe tener entre ${MIN_TICKET_TITLE_LENGTH} y ${MAX_TICKET_TITLE_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_REGEX, {
    message: 'El título no puede contener caracteres de control',
  })
  title!: string;

  @ApiProperty({
    description: 'Descripción detallada del incidente o solicitud',
    example:
      'El equipo dejó de encender tras una actualización de BIOS esta mañana.',
    minLength: MIN_TICKET_DESCRIPTION_LENGTH,
    maxLength: MAX_TICKET_DESCRIPTION_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) => trimIfString(value))
  @IsString({ message: 'La descripción debe ser una cadena de texto' })
  @MinLength(MIN_TICKET_DESCRIPTION_LENGTH, {
    message: `La descripción debe tener entre ${MIN_TICKET_DESCRIPTION_LENGTH} y ${MAX_TICKET_DESCRIPTION_LENGTH} caracteres`,
  })
  @MaxLength(MAX_TICKET_DESCRIPTION_LENGTH, {
    message: `La descripción debe tener entre ${MIN_TICKET_DESCRIPTION_LENGTH} y ${MAX_TICKET_DESCRIPTION_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX, {
    message: 'La descripción contiene caracteres de control no permitidos',
  })
  description!: string;

  @ApiPropertyOptional({
    description: 'Prioridad del ticket (por defecto MEDIUM)',
    enum: TicketPriority,
    default: TicketPriority.MEDIUM,
    example: TicketPriority.MEDIUM,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsEnum(TicketPriority, { message: 'La prioridad del ticket es inválida' })
  priority?: TicketPriority;

  @ApiProperty({
    description: 'Categoría del ticket',
    enum: TicketCategory,
    example: TicketCategory.HARDWARE,
  })
  @IsEnum(TicketCategory, { message: 'La categoría del ticket es inválida' })
  category!: TicketCategory;

  @ApiPropertyOptional({
    description:
      'UUID v4 del usuario solicitante (solo permitido en sesión MSP; en sesión CLIENT se rechaza con 403)',
    format: 'uuid',
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsUUID('4', { message: 'El requesterId debe ser un UUID v4 válido' })
  requesterId?: string | null;

  @ApiPropertyOptional({
    description:
      'UUID v4 del técnico MSP asignado (solo permitido en sesión MSP; en sesión CLIENT se rechaza con 403)',
    format: 'uuid',
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsUUID('4', { message: 'El assignedToId debe ser un UUID v4 válido' })
  assignedToId?: string | null;

  @ApiPropertyOptional({
    description: 'UUID v4 del activo vinculado al ticket (o null)',
    format: 'uuid',
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsUUID('4', { message: 'El assetId debe ser un UUID v4 válido' })
  assetId?: string | null;
}
