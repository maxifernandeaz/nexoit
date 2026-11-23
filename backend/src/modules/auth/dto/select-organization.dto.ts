import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsUUID } from 'class-validator';

export class SelectOrganizationDto {
  @ApiProperty({
    description: 'Identificador de la organización a seleccionar como activa',
    example: 'b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
  })
  @IsUUID('4', {
    message: 'El identificador de la organización debe ser un UUID válido',
  })
  @IsNotEmpty({ message: 'El identificador de la organización es obligatorio' })
  organizationId: string;
}
