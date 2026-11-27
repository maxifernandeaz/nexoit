import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE,
  NULL_FIELDS_NOT_ALLOWED_MESSAGE,
} from '../organizations.constants.js';
import {
  UpdateOrganizationDto,
  validateUpdateOrganizationPayload,
} from './update-organization.dto.js';

describe('UpdateOrganizationDto & validateUpdateOrganizationPayload', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
  });

  const metadata = {
    type: 'body' as const,
    metatype: UpdateOrganizationDto,
  };

  it('debe transformar y validar campos enviados correctamente', async () => {
    const transformed = (await pipe.transform(
      { name: '  Acme Support  ', slug: '  ACME-NEW-SLUG  ' },
      metadata,
    )) as UpdateOrganizationDto;

    expect(transformed.name).toBe('Acme Support');
    expect(transformed.slug).toBe('acme-new-slug');
    expect(() => validateUpdateOrganizationPayload(transformed)).not.toThrow();
  });

  it('debe rechazar payload vacío {} con AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE', async () => {
    const transformed = (await pipe.transform(
      {},
      metadata,
    )) as UpdateOrganizationDto;

    expect(() => validateUpdateOrganizationPayload(transformed)).toThrow(
      BadRequestException,
    );
    try {
      validateUpdateOrganizationPayload(transformed);
    } catch (err) {
      const error = err as BadRequestException;
      expect(error.getStatus()).toBe(400);
      expect(error.getResponse()).toEqual({
        statusCode: 400,
        message: AT_LEAST_ONE_FIELD_REQUIRED_MESSAGE,
      });
    }
  });

  it('debe rechazar explícitamente name: null con HTTP 400', async () => {
    const transformed = (await pipe.transform(
      { name: null },
      metadata,
    )) as UpdateOrganizationDto;

    expect(transformed.name).toBeNull();
    expect(() => validateUpdateOrganizationPayload(transformed)).toThrow(
      BadRequestException,
    );
    try {
      validateUpdateOrganizationPayload(transformed);
    } catch (err) {
      const error = err as BadRequestException;
      expect(error.getStatus()).toBe(400);
      expect(error.getResponse()).toEqual({
        statusCode: 400,
        message: NULL_FIELDS_NOT_ALLOWED_MESSAGE,
      });
    }
  });

  it('debe rechazar explícitamente slug: null con HTTP 400', async () => {
    const transformed = (await pipe.transform(
      { slug: null },
      metadata,
    )) as UpdateOrganizationDto;

    expect(transformed.slug).toBeNull();
    expect(() => validateUpdateOrganizationPayload(transformed)).toThrow(
      BadRequestException,
    );
    try {
      validateUpdateOrganizationPayload(transformed);
    } catch (err) {
      const error = err as BadRequestException;
      expect(error.getStatus()).toBe(400);
      expect(error.getResponse()).toEqual({
        statusCode: 400,
        message: NULL_FIELDS_NOT_ALLOWED_MESSAGE,
      });
    }
  });

  it('debe permitir actualizar únicamente name (slug undefined)', async () => {
    const transformed = (await pipe.transform(
      { name: 'Nuevo Nombre' },
      metadata,
    )) as UpdateOrganizationDto;

    expect(transformed.name).toBe('Nuevo Nombre');
    expect(transformed.slug).toBeUndefined();
    expect(() => validateUpdateOrganizationPayload(transformed)).not.toThrow();
  });

  it('debe permitir actualizar únicamente slug (name undefined)', async () => {
    const transformed = (await pipe.transform(
      { slug: 'nuevo-slug' },
      metadata,
    )) as UpdateOrganizationDto;

    expect(transformed.name).toBeUndefined();
    expect(transformed.slug).toBe('nuevo-slug');
    expect(() => validateUpdateOrganizationPayload(transformed)).not.toThrow();
  });
});
