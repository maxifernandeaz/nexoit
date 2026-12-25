import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @ApiProperty({
    description: 'Contraseña actual del usuario (sin trim)',
    example: 'ClaveActual!2026',
  })
  @IsString({ message: 'La contraseña actual debe ser una cadena de texto' })
  @MinLength(1, { message: 'La contraseña actual es obligatoria' })
  currentPassword!: string;

  @ApiProperty({
    description:
      'Nueva contraseña del usuario (sin trim, mínimo 12 caracteres)',
    example: 'NuevaClaveSegura!2026',
  })
  @IsString({ message: 'La nueva contraseña debe ser una cadena de texto' })
  @MinLength(1, { message: 'La nueva contraseña es obligatoria' })
  newPassword!: string;
}
