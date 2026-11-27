import { ApiProperty } from '@nestjs/swagger';
import { OrganizationResponseDto } from './organization-response.dto.js';

export class OrganizationListMetaDto {
  @ApiProperty({
    description: 'Número de página actual',
    example: 1,
  })
  page: number;

  @ApiProperty({
    description: 'Cantidad de elementos por página',
    example: 20,
  })
  limit: number;

  @ApiProperty({
    description: 'Total de organizaciones encontradas',
    example: 42,
  })
  total: number;

  @ApiProperty({
    description: 'Total de páginas calculadas',
    example: 3,
  })
  totalPages: number;
}

export class OrganizationListResponseDto {
  @ApiProperty({
    description: 'Listado de organizaciones',
    type: [OrganizationResponseDto],
  })
  items: OrganizationResponseDto[];

  @ApiProperty({
    description: 'Metadatos de paginación',
    type: OrganizationListMetaDto,
  })
  meta: OrganizationListMetaDto;
}
