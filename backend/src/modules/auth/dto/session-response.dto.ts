import { ApiProperty } from '@nestjs/swagger';
import { OrganizationType, Role } from '../../../database/entities/enums.js';

export class UserSummaryDto {
  @ApiProperty({
    description: 'Identificador único del usuario',
    example: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
  })
  id: string;

  @ApiProperty({
    description: 'Correo electrónico del usuario',
    example: 'user@example.com',
  })
  email: string;

  @ApiProperty({
    description: 'Nombre completo del usuario',
    example: 'Juan Pérez',
  })
  fullName: string;

  @ApiProperty({
    description: 'Rol de plataforma si corresponde',
    enum: Role,
    nullable: true,
    example: null,
  })
  platformRole: Role | null;
}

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

export class SessionResponseDto {
  @ApiProperty({
    description: 'Access token JWT en formato Bearer (null si requiere selección)',
    nullable: true,
    example: null,
  })
  accessToken: string | null;

  @ApiProperty({
    description: 'Tiempo de vida del access token en segundos (null si accessToken es null)',
    nullable: true,
    example: null,
  })
  expiresIn: number | null;

  @ApiProperty({
    description: 'Tipo de token (Bearer o null)',
    nullable: true,
    example: null,
    enum: ['Bearer'],
  })
  tokenType: 'Bearer' | null;

  @ApiProperty({
    description: 'Indica si el usuario debe seleccionar una organización activa',
    example: true,
  })
  requiresOrganizationSelection: boolean;

  @ApiProperty({
    description: 'Datos del usuario autenticado',
    type: () => UserSummaryDto,
  })
  user: UserSummaryDto;

  @ApiProperty({
    description: 'Organización actualmente activa (null si está pendiente o es PLATFORM_ADMIN)',
    type: () => OrganizationOptionDto,
    nullable: true,
    example: null,
  })
  activeOrganization: OrganizationOptionDto | null;

  @ApiProperty({
    description: 'Lista de organizaciones seleccionables ordenadas por nombre e id',
    type: () => [OrganizationOptionDto],
  })
  organizations: OrganizationOptionDto[];
}
