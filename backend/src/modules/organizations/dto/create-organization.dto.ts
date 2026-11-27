import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  MAX_NAME_LENGTH,
  MAX_SLUG_LENGTH,
  MIN_NAME_LENGTH,
  MIN_SLUG_LENGTH,
  NO_CONTROL_CHARACTERS_REGEX,
  SLUG_REGEX,
} from '../organizations.constants.js';

export class CreateOrganizationDto {
  @ApiProperty({
    description: 'Nombre de la organización',
    example: 'Acme Soporte',
    minLength: MIN_NAME_LENGTH,
    maxLength: MAX_NAME_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'El nombre debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El nombre es obligatorio' })
  @MinLength(MIN_NAME_LENGTH, {
    message: `El nombre debe tener entre ${MIN_NAME_LENGTH} y ${MAX_NAME_LENGTH} caracteres`,
  })
  @MaxLength(MAX_NAME_LENGTH, {
    message: `El nombre debe tener entre ${MIN_NAME_LENGTH} y ${MAX_NAME_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_REGEX, {
    message: 'El nombre no puede contener caracteres de control',
  })
  name: string;

  @ApiProperty({
    description: 'Slug único de la organización (formato kebab-case ASCII)',
    example: 'acme-soporte',
    minLength: MIN_SLUG_LENGTH,
    maxLength: MAX_SLUG_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString({ message: 'El slug debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El slug es obligatorio' })
  @MinLength(MIN_SLUG_LENGTH, {
    message: `El slug debe tener entre ${MIN_SLUG_LENGTH} y ${MAX_SLUG_LENGTH} caracteres`,
  })
  @MaxLength(MAX_SLUG_LENGTH, {
    message: `El slug debe tener entre ${MIN_SLUG_LENGTH} y ${MAX_SLUG_LENGTH} caracteres`,
  })
  @Matches(SLUG_REGEX, {
    message:
      'El slug debe contener solo letras minúsculas y dígitos separados por guiones simples',
  })
  slug: string;
}
