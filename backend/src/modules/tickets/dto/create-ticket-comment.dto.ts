import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  MAX_TICKET_COMMENT_BODY_LENGTH,
  MIN_TICKET_COMMENT_BODY_LENGTH,
  NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX,
} from '../tickets.constants.js';
import { parseStrictBoolean, trimIfString } from './ticket-dto.transforms.js';

export class CreateTicketCommentDto {
  @ApiProperty({
    description: 'Contenido del comentario',
    example: 'Se verificó la fuente de alimentación y se solicitó reemplazo.',
    minLength: MIN_TICKET_COMMENT_BODY_LENGTH,
    maxLength: MAX_TICKET_COMMENT_BODY_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) => trimIfString(value))
  @IsString({ message: 'El comentario debe ser una cadena de texto' })
  @MinLength(MIN_TICKET_COMMENT_BODY_LENGTH, {
    message: `El comentario debe tener entre ${MIN_TICKET_COMMENT_BODY_LENGTH} y ${MAX_TICKET_COMMENT_BODY_LENGTH} caracteres`,
  })
  @MaxLength(MAX_TICKET_COMMENT_BODY_LENGTH, {
    message: `El comentario debe tener entre ${MIN_TICKET_COMMENT_BODY_LENGTH} y ${MAX_TICKET_COMMENT_BODY_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX, {
    message: 'El comentario contiene caracteres de control no permitidos',
  })
  body!: string;

  @ApiPropertyOptional({
    description:
      'Indica si es una nota interna visible solo para personal del MSP (por defecto false; true rechazado con 403 para clientes)',
    default: false,
    example: false,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => parseStrictBoolean(value))
  @IsBoolean({
    message: 'isInternal debe ser un valor booleano (true o false)',
  })
  isInternal?: boolean;
}
