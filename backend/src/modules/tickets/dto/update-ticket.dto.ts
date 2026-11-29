import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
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
  TicketStatus,
} from '../../../database/entities/enums.js';
import {
  AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE,
  MAX_TICKET_DESCRIPTION_LENGTH,
  MAX_TICKET_TITLE_LENGTH,
  MIN_TICKET_DESCRIPTION_LENGTH,
  MIN_TICKET_TITLE_LENGTH,
  NON_NULLABLE_TICKET_FIELDS_MESSAGE,
  NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX,
  NO_CONTROL_CHARACTERS_REGEX,
} from '../tickets.constants.js';
import { trimIfString } from './ticket-dto.transforms.js';

export class UpdateTicketDto {
  @ApiPropertyOptional({
    description: 'Título resumido del ticket (solo MSP)',
    example: 'No enciende notebook de gerencia',
    minLength: MIN_TICKET_TITLE_LENGTH,
    maxLength: MAX_TICKET_TITLE_LENGTH,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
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
  title?: string;

  @ApiPropertyOptional({
    description: 'Descripción detallada del incidente o solicitud (solo MSP)',
    minLength: MIN_TICKET_DESCRIPTION_LENGTH,
    maxLength: MAX_TICKET_DESCRIPTION_LENGTH,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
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
  description?: string;

  @ApiPropertyOptional({
    description: 'Prioridad del ticket (solo MSP)',
    enum: TicketPriority,
    example: TicketPriority.HIGH,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsEnum(TicketPriority, { message: 'La prioridad del ticket es inválida' })
  priority?: TicketPriority;

  @ApiPropertyOptional({
    description: 'Categoría del ticket (solo MSP)',
    enum: TicketCategory,
    example: TicketCategory.HARDWARE,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsEnum(TicketCategory, { message: 'La categoría del ticket es inválida' })
  category?: TicketCategory;

  @ApiPropertyOptional({
    description:
      'Nuevo estado del ticket (MSP según matriz de transiciones; CLIENT solo RESOLVED -> CLOSED | OPEN)',
    enum: TicketStatus,
    example: TicketStatus.IN_PROGRESS,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsEnum(TicketStatus, { message: 'El estado del ticket es inválido' })
  status?: TicketStatus;

  @ApiPropertyOptional({
    description:
      'UUID v4 del técnico MSP asignado (o null para desasignar; solo MSP)',
    format: 'uuid',
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsUUID('4', { message: 'El assignedToId debe ser un UUID v4 válido' })
  assignedToId?: string | null;

  @ApiPropertyOptional({
    description:
      'UUID v4 del activo vinculado al ticket (o null para desvincular; solo MSP)',
    format: 'uuid',
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsUUID('4', { message: 'El assetId debe ser un UUID v4 válido' })
  assetId?: string | null;
}

/**
 * Valida de forma explícita y segura (sin `any`) que el payload de actualización:
 * 1. No contenga `null` en campos no anulables (`title`, `description`, `priority`, `category`, `status`).
 * 2. Contenga al menos una propiedad editable presente (rechaza `{}` con HTTP 400).
 */
export function validateUpdateTicketPayload(dto: UpdateTicketDto): void {
  const titleValue: unknown = dto.title;
  const descriptionValue: unknown = dto.description;
  const priorityValue: unknown = dto.priority;
  const categoryValue: unknown = dto.category;
  const statusValue: unknown = dto.status;

  if (
    titleValue === null ||
    descriptionValue === null ||
    priorityValue === null ||
    categoryValue === null ||
    statusValue === null
  ) {
    throw new BadRequestException({
      statusCode: 400,
      message: NON_NULLABLE_TICKET_FIELDS_MESSAGE,
    });
  }

  const hasAnyProperty =
    dto.title !== undefined ||
    dto.description !== undefined ||
    dto.priority !== undefined ||
    dto.category !== undefined ||
    dto.status !== undefined ||
    dto.assignedToId !== undefined ||
    dto.assetId !== undefined;

  if (!hasAnyProperty) {
    throw new BadRequestException({
      statusCode: 400,
      message: AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE,
    });
  }
}
