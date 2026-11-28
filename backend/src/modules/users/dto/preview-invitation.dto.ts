import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';
import { INVITATION_TOKEN_REGEX } from '../users.constants.js';

export class PreviewInvitationDto {
  @ApiProperty({
    description: 'Token de invitación de 43 caracteres base64url',
    example: 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE',
  })
  @IsString({ message: 'El token debe ser una cadena de texto' })
  @Matches(INVITATION_TOKEN_REGEX, {
    message: 'El token de invitación tiene un formato inválido',
  })
  token!: string;
}
