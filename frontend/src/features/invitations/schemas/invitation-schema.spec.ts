import { describe, expect, it } from 'vitest';
import { ORGANIZATION_ROLES } from '../../users/schemas/membership-schema';
import { createInvitationSchema } from './invitation-schema';

describe('invitation-schema', () => {
  it('normaliza el email con trim y minúsculas y acepta roles del contrato', () => {
    for (const role of ORGANIZATION_ROLES) {
      expect(
        createInvitationSchema.safeParse({
          email: '  Nueva.Persona@Acme.com  ',
          role,
        }).success,
      ).toBe(true);
    }

    expect(
      createInvitationSchema.parse({
        email: '  Nueva.Persona@Acme.com  ',
        role: 'CLIENT_USER',
      }),
    ).toEqual({
      email: 'nueva.persona@acme.com',
      role: 'CLIENT_USER',
    });
  });

  it('rechaza emails vacíos, inválidos o demasiado largos', () => {
    const longEmail = `${'a'.repeat(250)}@acme.com`;

    expect(
      createInvitationSchema.safeParse({ email: '   ', role: 'CLIENT_USER' })
        .success,
    ).toBe(false);
    expect(
      createInvitationSchema.safeParse({
        email: 'no-es-un-email',
        role: 'CLIENT_USER',
      }).success,
    ).toBe(false);
    expect(
      createInvitationSchema.safeParse({
        email: longEmail,
        role: 'CLIENT_USER',
      }).success,
    ).toBe(false);
  });

  it('rechaza roles fuera del contrato y payloads incompletos', () => {
    expect(
      createInvitationSchema.safeParse({
        email: 'usuario@acme.com',
        role: 'PLATFORM_ADMIN',
      }).success,
    ).toBe(false);

    expect(
      createInvitationSchema.safeParse({ email: 'usuario@acme.com' }).success,
    ).toBe(false);

    expect(
      createInvitationSchema.safeParse({ role: 'CLIENT_USER' }).success,
    ).toBe(false);
  });
});
