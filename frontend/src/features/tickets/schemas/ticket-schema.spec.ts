import { describe, expect, it } from 'vitest';
import {
  buildUpdateTicketPayload,
  createTicketCommentSchema,
  createTicketFormSchema,
  editTicketFormSchema,
} from './ticket-schema';

describe('ticket-schema', () => {
  it('valida createTicketFormSchema normalizando espacios y UUIDs vacíos a null', () => {
    const parsed = createTicketFormSchema.parse({
      organizationId: '11111111-1111-4111-8111-111111111111',
      title: '  Notebook no enciende  ',
      description: '  Línea 1\nLínea 2\tcon tab  ',
      category: 'HARDWARE',
      priority: 'HIGH',
      requesterId: '',
      assignedToId: '',
      assetId: '22222222-2222-4222-8222-222222222222',
    });

    expect(parsed.title).toBe('Notebook no enciende');
    expect(parsed.description).toBe('Línea 1\nLínea 2\tcon tab');
    expect(parsed.requesterId).toBeNull();
    expect(parsed.assignedToId).toBeNull();
    expect(parsed.assetId).toBe('22222222-2222-4222-8222-222222222222');
  });

  it('rechaza títulos cortos o caracteres de control no permitidos', () => {
    const shortTitle = createTicketFormSchema.safeParse({
      organizationId: '',
      title: 'ab',
      description: 'Descripción válida',
      category: 'OTHER',
      priority: 'MEDIUM',
      requesterId: '',
      assignedToId: '',
      assetId: '',
    });
    expect(shortTitle.success).toBe(false);

    const controlCharTitle = createTicketFormSchema.safeParse({
      organizationId: '',
      title: 'Título\u0000inválido',
      description: 'Descripción válida',
      category: 'OTHER',
      priority: 'MEDIUM',
      requesterId: '',
      assignedToId: '',
      assetId: '',
    });
    expect(controlCharTitle.success).toBe(false);
  });

  it('construye payload delta en buildUpdateTicketPayload', () => {
    const original = {
      title: 'Error de red',
      description: 'Detalle original',
      priority: 'MEDIUM' as const,
      category: 'NETWORK' as const,
      status: 'OPEN' as const,
      assignedToId: null,
      assetId: '22222222-2222-4222-8222-222222222222',
    };

    const next = editTicketFormSchema.parse({
      title: 'Error de red',
      description: 'Detalle original',
      priority: 'URGENT',
      category: 'NETWORK',
      status: 'IN_PROGRESS',
      assignedToId: '33333333-3333-4333-8333-333333333333',
      assetId: '',
    });

    expect(buildUpdateTicketPayload(original, next)).toEqual({
      priority: 'URGENT',
      status: 'IN_PROGRESS',
      assignedToId: '33333333-3333-4333-8333-333333333333',
      assetId: null,
    });
  });

  it('valida createTicketCommentSchema rechazando vacío y permitiendo saltos de línea', () => {
    expect(
      createTicketCommentSchema.safeParse({ body: '   ', isInternal: false })
        .success,
    ).toBe(false);
    expect(
      createTicketCommentSchema.parse({
        body: '  Nota\nmultilínea  ',
        isInternal: true,
      }),
    ).toEqual({
      body: 'Nota\nmultilínea',
      isInternal: true,
    });
  });
});
