import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { CreateOrganizationDto } from './create-organization.dto.js';
import {
  AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE,
  MAX_NAME_LENGTH,
  MAX_SLUG_LENGTH,
  MIN_NAME_LENGTH,
  MIN_SLUG_LENGTH,
  NULL_FIELDS_NOT_ALLOWED_MESSAGE,
} from '../organizations.constants.js';

export class UpdateOrganizationDto extends PartialType(CreateOrganizationDto) {
  @ApiPropertyOptional({
    description: 'Nombre de la organización',
    example: 'Acme Soporte Sur',
    minLength: MIN_NAME_LENGTH,
    maxLength: MAX_NAME_LENGTH,
  })
  override name?: string;

  @ApiPropertyOptional({
    description: 'Slug único de la organización (formato kebab-case ASCII)',
    example: 'acme-soporte-sur',
    minLength: MIN_SLUG_LENGTH,
    maxLength: MAX_SLUG_LENGTH,
  })
  override slug?: string;
}

/**
 * Valida de forma explícita y segura (sin `any`) que el payload de actualización:
 * 1. No contenga `null` en `name` o `slug` (rechaza con HTTP 400).
 * 2. Contenga al menos un campo editable (`name` o `slug` definido) (rechaza `{}` con HTTP 400).
 */
export function validateUpdateOrganizationPayload(
  dto: UpdateOrganizationDto,
): void {
  const nameValue: unknown = dto.name;
  const slugValue: unknown = dto.slug;

  if (nameValue === null || slugValue === null) {
    throw new BadRequestException({
      statusCode: 400,
      message: NULL_FIELDS_NOT_ALLOWED_MESSAGE,
    });
  }

  if (dto.name === undefined && dto.slug === undefined) {
    throw new BadRequestException({
      statusCode: 400,
      message: AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE,
    });
  }
}
