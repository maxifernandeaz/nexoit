import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  INVITATION_TOKEN_REGEX,
  MAX_FULL_NAME_LENGTH,
  MIN_FULL_NAME_LENGTH,
  NO_CONTROL_CHARACTERS_REGEX,
} from '../users.constants.js';

export class AcceptInvitationDto {
  @ApiProperty({
    description: 'Token de invitación de 43 caracteres base64url',
    example: 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE',
  })
  @IsString({ message: 'El token debe ser una cadena de texto' })
  @Matches(INVITATION_TOKEN_REGEX, {
    message: 'El token de invitación tiene un formato inválido',
  })
  token!: string;

  @ApiProperty({
    description:
      'Contraseña nueva (si es cuenta nueva) o contraseña actual (si el usuario ya existe). No aplica trim.',
    example: 'ClaveSegura!2026',
  })
  @IsString({ message: 'La contraseña debe ser una cadena de texto' })
  @MinLength(1, { message: 'La contraseña es obligatoria' })
  password!: string;

  @ApiPropertyOptional({
    description:
      'Nombre completo del usuario (obligatorio si la cuenta es nueva; ignorado si ya existe)',
    minLength: MIN_FULL_NAME_LENGTH,
    maxLength: MAX_FULL_NAME_LENGTH,
    example: 'Ana García',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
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
  fullName?: string;
}
