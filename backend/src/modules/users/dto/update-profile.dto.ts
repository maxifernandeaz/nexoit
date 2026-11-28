import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import {
  MAX_FULL_NAME_LENGTH,
  MIN_FULL_NAME_LENGTH,
  NO_CONTROL_CHARACTERS_REGEX,
} from '../users.constants.js';

export class UpdateProfileDto {
  @ApiProperty({
    description: 'Nombre completo del usuario autenticado',
    minLength: MIN_FULL_NAME_LENGTH,
    maxLength: MAX_FULL_NAME_LENGTH,
    example: 'Ana García',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'El nombre completo debe ser una cadena de texto' })
  @MinLength(MIN_FULL_NAME_LENGTH, {
    message: `El nombre completo debe tener al menos ${MIN_FULL_NAME_LENGTH} caracteres`,
  })
  @MaxLength(MAX_FULL_NAME_LENGTH, {
    message: `El nombre completo no puede superar ${MAX_FULL_NAME_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_REGEX, {
    message: 'El nombre completo contiene caracteres de control no permitidos',
  })
  fullName!: string;
}
