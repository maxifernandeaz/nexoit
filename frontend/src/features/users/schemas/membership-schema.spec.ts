import { describe, expect, it } from 'vitest';
import {
  ORGANIZATION_ROLES,
  updateMembershipSchema,
} from './membership-schema';

describe('membership-schema', () => {
  it('expone el enum completo de roles de organización', () => {
    expect(ORGANIZATION_ROLES).toEqual([
      'MSP_ADMIN',
      'MSP_TECHNICIAN',
      'CLIENT_ADMIN',
      'CLIENT_USER',
    ]);
  });

  it('acepta un rol válido y un estado activo booleano', () => {
    for (const role of ORGANIZATION_ROLES) {
      expect(
        updateMembershipSchema.safeParse({ role, isActive: true }).success,
      ).toBe(true);
    }

    expect(
      updateMembershipSchema.parse({ role: 'CLIENT_USER', isActive: false }),
    ).toEqual({ role: 'CLIENT_USER', isActive: false });
  });

  it('rechaza roles fuera del contrato y estados no booleanos', () => {
    expect(
      updateMembershipSchema.safeParse({
        role: 'PLATFORM_ADMIN',
        isActive: true,
      }).success,
    ).toBe(false);

    expect(
      updateMembershipSchema.safeParse({
        role: 'CLIENT_USER',
        isActive: 'true',
      }).success,
    ).toBe(false);

    expect(
      updateMembershipSchema.safeParse({ role: 'CLIENT_USER' }).success,
    ).toBe(false);
  });
});
