import { ApiProperty } from '@nestjs/swagger';
import { OrganizationType, Role } from '../../../database/entities/enums.js';

export class OrganizationOptionDto {
  @ApiProperty({
    description: 'Identificador único de la organización',
    example: 'b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
  })
  id: string;

  @ApiProperty({
    description: 'Nombre de la organización',
    example: 'Empresa Cliente S.A.',
  })
  name: string;

  @ApiProperty({
    description: 'Slug de la organización',
    example: 'empresa-cliente',
  })
  slug: string;

  @ApiProperty({
    description: 'Tipo de organización',
    enum: OrganizationType,
    example: OrganizationType.CLIENT,
  })
  type: OrganizationType;

  @ApiProperty({
    description: 'Identificador de la MSP padre (null para organizaciones MSP)',
    nullable: true,
    example: 'c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33',
  })
  mspId: string | null;

  @ApiProperty({
    description: 'Rol efectivo en la organización',
    enum: Role,
    example: Role.MSP_ADMIN,
  })
  role: Role;
}

export class OrganizationsResponseDto {
  @ApiProperty({
    description:
      'Lista de organizaciones seleccionables ordenadas por nombre e id',
    type: () => [OrganizationOptionDto],
  })
  organizations: OrganizationOptionDto[];
}
