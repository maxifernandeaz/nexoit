import { ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { OrganizationStatus } from '../../../database/entities/enums.js';
import { ListOrganizationsQueryDto } from './list-organizations-query.dto.js';

describe('ListOrganizationsQueryDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
  });

  const metadata = {
    type: 'query' as const,
    metatype: ListOrganizationsQueryDto,
  };

  it('debe asignar valores por defecto cuando no se pasan parámetros', async () => {
    const result = (await pipe.transform(
      {},
      metadata,
    )) as ListOrganizationsQueryDto;

    expect(result.page).toBe(1);
    expect(result.limit).toBe(20);
    expect(result.status).toBeUndefined();
    expect(result.search).toBeUndefined();
  });

  it('debe transformar ?search="" o ?search="   " en undefined sin lanzar error de validación', async () => {
    const emptyResult = (await pipe.transform(
      { search: '' },
      metadata,
    )) as ListOrganizationsQueryDto;
    expect(emptyResult.search).toBeUndefined();

    const spacesResult = (await pipe.transform(
      { search: '    ' },
      metadata,
    )) as ListOrganizationsQueryDto;
    expect(spacesResult.search).toBeUndefined();
  });

  it('debe recortar espacios y aceptar búsqueda válida', async () => {
    const result = (await pipe.transform(
      { search: '  acme corp  ' },
      metadata,
    )) as ListOrganizationsQueryDto;

    expect(result.search).toBe('acme corp');
  });

  it('debe rechazar search mayor a 100 caracteres tras trim', async () => {
    await expect(
      pipe.transform({ search: 'a'.repeat(101) }, metadata),
    ).rejects.toThrow();
  });

  it('debe convertir page y limit numéricos desde string', async () => {
    const result = (await pipe.transform(
      { page: '2', limit: '50' },
      metadata,
    )) as ListOrganizationsQueryDto;

    expect(result.page).toBe(2);
    expect(result.limit).toBe(50);
  });

  it('debe rechazar page < 1 o limit < 1 o limit > 100', async () => {
    await expect(pipe.transform({ page: '0' }, metadata)).rejects.toThrow();
    await expect(pipe.transform({ limit: '0' }, metadata)).rejects.toThrow();
    await expect(pipe.transform({ limit: '101' }, metadata)).rejects.toThrow();
  });

  it('debe validar status como ACTIVE o SUSPENDED', async () => {
    const active = (await pipe.transform(
      { status: OrganizationStatus.ACTIVE },
      metadata,
    )) as ListOrganizationsQueryDto;
    expect(active.status).toBe(OrganizationStatus.ACTIVE);

    const suspended = (await pipe.transform(
      { status: OrganizationStatus.SUSPENDED },
      metadata,
    )) as ListOrganizationsQueryDto;
    expect(suspended.status).toBe(OrganizationStatus.SUSPENDED);

    await expect(
      pipe.transform({ status: 'INVALID_STATUS' }, metadata),
    ).rejects.toThrow();
  });
});
