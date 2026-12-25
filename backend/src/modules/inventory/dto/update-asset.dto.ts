import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import type { AssetSpecifications } from '../../../database/entities/asset.entity.js';
import {
  AssetCategory,
  AssetStatus,
} from '../../../database/entities/enums.js';
import { validateAndNormalizeSpecifications } from '../inventory-rules.js';
import {
  AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE,
  MAX_ASSET_NAME_LENGTH,
  MAX_ASSET_TAG_LENGTH,
  MAX_BRAND_LENGTH,
  MAX_LOCATION_LENGTH,
  MAX_MODEL_LENGTH,
  MAX_NOTES_LENGTH,
  MAX_SERIAL_NUMBER_LENGTH,
  MIN_ASSET_NAME_LENGTH,
  MIN_ASSET_TAG_LENGTH,
  MIN_BRAND_LENGTH,
  MIN_LOCATION_LENGTH,
  MIN_MODEL_LENGTH,
  MIN_NOTES_LENGTH,
  MIN_SERIAL_NUMBER_LENGTH,
  NON_NULLABLE_ASSET_FIELDS_MESSAGE,
  NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX,
  NO_CONTROL_CHARACTERS_REGEX,
} from '../inventory.constants.js';

function trimToNullOrValue(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function trimUpperToNullOrValue(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim().toUpperCase();
  return trimmed === '' ? null : trimmed;
}

export class UpdateAssetDto {
  @ApiPropertyOptional({
    description:
      'UUID v4 del usuario asignado al activo (o null para desasignar)',
    format: 'uuid',
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsUUID('4', { message: 'El assignedUserId debe ser un UUID v4 válido' })
  assignedUserId?: string | null;

  @ApiPropertyOptional({
    description: 'Nombre del activo',
    example: 'Laptop Dell Latitude 5540',
    minLength: MIN_ASSET_NAME_LENGTH,
    maxLength: MAX_ASSET_NAME_LENGTH,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'El nombre debe ser una cadena de texto' })
  @MinLength(MIN_ASSET_NAME_LENGTH, {
    message: `El nombre debe tener entre ${MIN_ASSET_NAME_LENGTH} y ${MAX_ASSET_NAME_LENGTH} caracteres`,
  })
  @MaxLength(MAX_ASSET_NAME_LENGTH, {
    message: `El nombre debe tener entre ${MIN_ASSET_NAME_LENGTH} y ${MAX_ASSET_NAME_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_REGEX, {
    message: 'El nombre no puede contener caracteres de control',
  })
  name?: string;

  @ApiPropertyOptional({
    description:
      'Etiqueta única del activo dentro de la organización (normalizada a mayúsculas, o null para limpiar)',
    example: 'NB-001',
    minLength: MIN_ASSET_TAG_LENGTH,
    maxLength: MAX_ASSET_TAG_LENGTH,
    nullable: true,
    type: String,
  })
  @Transform(({ value }: { value: unknown }) => trimUpperToNullOrValue(value))
  @IsOptional()
  @IsString({ message: 'assetTag debe ser una cadena de texto' })
  @MinLength(MIN_ASSET_TAG_LENGTH, {
    message: `assetTag debe tener entre ${MIN_ASSET_TAG_LENGTH} y ${MAX_ASSET_TAG_LENGTH} caracteres`,
  })
  @MaxLength(MAX_ASSET_TAG_LENGTH, {
    message: `assetTag debe tener entre ${MIN_ASSET_TAG_LENGTH} y ${MAX_ASSET_TAG_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_REGEX, {
    message: 'assetTag no puede contener caracteres de control',
  })
  assetTag?: string | null;

  @ApiPropertyOptional({
    description: 'Categoría física del activo',
    enum: AssetCategory,
    example: AssetCategory.LAPTOP,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsEnum(AssetCategory, { message: 'La categoría del activo es inválida' })
  category?: AssetCategory;

  @ApiPropertyOptional({
    description: 'Estado del activo',
    enum: AssetStatus,
    example: AssetStatus.ACTIVE,
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsEnum(AssetStatus, { message: 'El estado del activo es inválido' })
  status?: AssetStatus;

  @ApiPropertyOptional({
    description: 'Marca del activo (o null para limpiar)',
    example: 'Dell',
    minLength: MIN_BRAND_LENGTH,
    maxLength: MAX_BRAND_LENGTH,
    nullable: true,
    type: String,
  })
  @Transform(({ value }: { value: unknown }) => trimToNullOrValue(value))
  @IsOptional()
  @IsString({ message: 'brand debe ser una cadena de texto' })
  @MinLength(MIN_BRAND_LENGTH, {
    message: `brand debe tener entre ${MIN_BRAND_LENGTH} y ${MAX_BRAND_LENGTH} caracteres`,
  })
  @MaxLength(MAX_BRAND_LENGTH, {
    message: `brand debe tener entre ${MIN_BRAND_LENGTH} y ${MAX_BRAND_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_REGEX, {
    message: 'brand no puede contener caracteres de control',
  })
  brand?: string | null;

  @ApiPropertyOptional({
    description: 'Modelo del activo (o null para limpiar)',
    example: 'Latitude 5540',
    minLength: MIN_MODEL_LENGTH,
    maxLength: MAX_MODEL_LENGTH,
    nullable: true,
    type: String,
  })
  @Transform(({ value }: { value: unknown }) => trimToNullOrValue(value))
  @IsOptional()
  @IsString({ message: 'model debe ser una cadena de texto' })
  @MinLength(MIN_MODEL_LENGTH, {
    message: `model debe tener entre ${MIN_MODEL_LENGTH} y ${MAX_MODEL_LENGTH} caracteres`,
  })
  @MaxLength(MAX_MODEL_LENGTH, {
    message: `model debe tener entre ${MIN_MODEL_LENGTH} y ${MAX_MODEL_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_REGEX, {
    message: 'model no puede contener caracteres de control',
  })
  model?: string | null;

  @ApiPropertyOptional({
    description: 'Número de serie del activo (o null para limpiar)',
    example: 'SN-ABC-12345',
    minLength: MIN_SERIAL_NUMBER_LENGTH,
    maxLength: MAX_SERIAL_NUMBER_LENGTH,
    nullable: true,
    type: String,
  })
  @Transform(({ value }: { value: unknown }) => trimToNullOrValue(value))
  @IsOptional()
  @IsString({ message: 'serialNumber debe ser una cadena de texto' })
  @MinLength(MIN_SERIAL_NUMBER_LENGTH, {
    message: `serialNumber debe tener entre ${MIN_SERIAL_NUMBER_LENGTH} y ${MAX_SERIAL_NUMBER_LENGTH} caracteres`,
  })
  @MaxLength(MAX_SERIAL_NUMBER_LENGTH, {
    message: `serialNumber debe tener entre ${MIN_SERIAL_NUMBER_LENGTH} y ${MAX_SERIAL_NUMBER_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_REGEX, {
    message: 'serialNumber no puede contener caracteres de control',
  })
  serialNumber?: string | null;

  @ApiPropertyOptional({
    description: 'Ubicación física del activo (o null para limpiar)',
    example: 'Oficina Central - Piso 3',
    minLength: MIN_LOCATION_LENGTH,
    maxLength: MAX_LOCATION_LENGTH,
    nullable: true,
    type: String,
  })
  @Transform(({ value }: { value: unknown }) => trimToNullOrValue(value))
  @IsOptional()
  @IsString({ message: 'location debe ser una cadena de texto' })
  @MinLength(MIN_LOCATION_LENGTH, {
    message: `location debe tener entre ${MIN_LOCATION_LENGTH} y ${MAX_LOCATION_LENGTH} caracteres`,
  })
  @MaxLength(MAX_LOCATION_LENGTH, {
    message: `location debe tener entre ${MIN_LOCATION_LENGTH} y ${MAX_LOCATION_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_REGEX, {
    message: 'location no puede contener caracteres de control',
  })
  location?: string | null;

  @ApiPropertyOptional({
    description: 'Notas operativas sobre el activo (o null para limpiar)',
    minLength: MIN_NOTES_LENGTH,
    maxLength: MAX_NOTES_LENGTH,
    nullable: true,
    type: String,
  })
  @Transform(({ value }: { value: unknown }) => trimToNullOrValue(value))
  @IsOptional()
  @IsString({ message: 'notes debe ser una cadena de texto' })
  @MinLength(MIN_NOTES_LENGTH, {
    message: `notes debe tener entre ${MIN_NOTES_LENGTH} y ${MAX_NOTES_LENGTH} caracteres`,
  })
  @MaxLength(MAX_NOTES_LENGTH, {
    message: `notes debe tener entre ${MIN_NOTES_LENGTH} y ${MAX_NOTES_LENGTH} caracteres`,
  })
  @Matches(NO_CONTROL_CHARACTERS_EXCEPT_NEWLINES_TABS_REGEX, {
    message: 'notes contiene caracteres de control no permitidos',
  })
  notes?: string | null;

  @ApiPropertyOptional({
    description: 'Especificaciones técnicas planas (o null para limpiar)',
    example: { ramGb: 32, ssdGb: 512 },
    nullable: true,
    type: 'object',
    additionalProperties: true,
  })
  @Transform(({ value, obj }: { value: unknown; obj?: unknown }) => {
    const raw =
      obj && typeof obj === 'object'
        ? (obj as Record<string, unknown>).specifications
        : value;
    return validateAndNormalizeSpecifications(raw);
  })
  @IsOptional()
  @IsObject({ message: 'specifications debe ser un objeto plano o null' })
  specifications?: AssetSpecifications | null;
}

/**
 * Valida de forma explícita y segura (sin `any`) que el payload de actualización:
 * 1. No contenga `null` en campos no anulables (`name`, `category`, `status`).
 * 2. Contenga al menos una propiedad editable presente (rechaza `{}` con HTTP 400).
 */
export function validateUpdateAssetPayload(dto: UpdateAssetDto): void {
  const nameValue: unknown = dto.name;
  const categoryValue: unknown = dto.category;
  const statusValue: unknown = dto.status;

  if (nameValue === null || categoryValue === null || statusValue === null) {
    throw new BadRequestException({
      statusCode: 400,
      message: NON_NULLABLE_ASSET_FIELDS_MESSAGE,
    });
  }

  const hasAnyProperty =
    dto.assignedUserId !== undefined ||
    dto.name !== undefined ||
    dto.assetTag !== undefined ||
    dto.category !== undefined ||
    dto.status !== undefined ||
    dto.brand !== undefined ||
    dto.model !== undefined ||
    dto.serialNumber !== undefined ||
    dto.location !== undefined ||
    dto.notes !== undefined ||
    dto.specifications !== undefined;

  if (!hasAnyProperty) {
    throw new BadRequestException({
      statusCode: 400,
      message: AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE,
    });
  }
}
