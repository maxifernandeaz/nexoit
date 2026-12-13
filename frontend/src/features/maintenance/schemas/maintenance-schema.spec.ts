import { describe, expect, it } from 'vitest';
import { isoUtcToDateTimeLocal } from '../lib/maintenance-formatters';
import {
  buildUpdateMaintenanceTaskPayload,
  cancelMaintenanceTaskSchema,
  completeMaintenanceTaskSchema,
  createMaintenanceTaskFormSchema,
  editMaintenanceTaskFormSchema,
} from './maintenance-schema';

describe('maintenance-schema', () => {
  it('valida alta de tarea y normaliza descripción vacía a null', () => {
    const parsed = createMaintenanceTaskFormSchema.parse({
      organizationId: '11111111-1111-4111-8111-111111111111',
      title: '  Limpieza de rack  ',
      description: '   ',
      priority: 'HIGH',
      frequency: 'MONTHLY',
      scheduledAtLocal: '2026-12-20T10:00',
      assignedToId: '',
      assetId: '',
    });

    expect(parsed.title).toBe('Limpieza de rack');
    expect(parsed.description).toBeNull();
    expect(parsed.assignedToId).toBeNull();
    expect(parsed.assetId).toBeNull();
  });

  it('rechaza título corto o con caracteres de control', () => {
    expect(
      createMaintenanceTaskFormSchema.safeParse({
        organizationId: '',
        title: 'ab',
        description: '',
        priority: 'MEDIUM',
        frequency: 'NONE',
        scheduledAtLocal: '2026-12-20T10:00',
        assignedToId: '',
        assetId: '',
      }).success,
    ).toBe(false);

    expect(
      createMaintenanceTaskFormSchema.safeParse({
        organizationId: '',
        title: 'Tarea\u0000inválida',
        description: '',
        priority: 'MEDIUM',
        frequency: 'NONE',
        scheduledAtLocal: '2026-12-20T10:00',
        assignedToId: '',
        assetId: '',
      }).success,
    ).toBe(false);
  });

  it('buildUpdateMaintenanceTaskPayload envía solo delta y bloquea scheduledAt cuando status !== SCHEDULED', () => {
    const scheduledIso = '2026-12-20T15:00:00.000Z';
    const localValue = isoUtcToDateTimeLocal(scheduledIso);

    const parsed = editMaintenanceTaskFormSchema.parse({
      title: 'Título actualizado',
      description: '',
      priority: 'MEDIUM',
      frequency: 'NONE',
      scheduledAtLocal: '2026-12-21T16:00',
      assignedToId: '',
      assetId: '',
    });

    const inProgressDelta = buildUpdateMaintenanceTaskPayload(
      {
        title: 'Título original',
        description: null,
        priority: 'MEDIUM',
        frequency: 'NONE',
        status: 'IN_PROGRESS',
        scheduledAt: scheduledIso,
        assignedToId: null,
        assetId: null,
      },
      parsed,
    );

    expect(inProgressDelta).toEqual({
      title: 'Título actualizado',
    });
    expect(inProgressDelta.scheduledAt).toBeUndefined();

    const scheduledDelta = buildUpdateMaintenanceTaskPayload(
      {
        title: 'Título original',
        description: null,
        priority: 'MEDIUM',
        frequency: 'NONE',
        status: 'SCHEDULED',
        scheduledAt: scheduledIso,
        assignedToId: null,
        assetId: null,
      },
      { ...parsed, scheduledAtLocal: localValue },
    );

    expect(scheduledDelta).toEqual({
      title: 'Título actualizado',
    });
  });

  it('normaliza completionNotes y cancellationReason vacíos a null', () => {
    expect(
      completeMaintenanceTaskSchema.parse({ completionNotes: '  ' }),
    ).toEqual({ completionNotes: null });
    expect(
      cancelMaintenanceTaskSchema.parse({ cancellationReason: '  Motivo  ' }),
    ).toEqual({ cancellationReason: 'Motivo' });
  });
});
