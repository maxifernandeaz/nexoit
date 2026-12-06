import { describe, expect, it } from 'vitest';
import type { OrganizationType } from '@/api/generated';
import { getOrganizationRoleOptions } from './role-options';

const organizationTypes: OrganizationType[] = ['MSP', 'CLIENT'];

describe('getOrganizationRoleOptions', () => {
  it('PLATFORM_ADMIN solo puede invitar MSP_ADMIN sobre organizaciones MSP', () => {
    const actor = { platformRole: 'PLATFORM_ADMIN' as const, role: null };

    expect(getOrganizationRoleOptions(actor, 'MSP')).toEqual(['MSP_ADMIN']);
    expect(getOrganizationRoleOptions(actor, 'CLIENT')).toEqual([]);
  });

  it('MSP_ADMIN obtiene roles MSP sobre su MSP y roles CLIENT sobre una CLIENT', () => {
    const actor = { platformRole: null, role: 'MSP_ADMIN' as const };

    expect(getOrganizationRoleOptions(actor, 'MSP')).toEqual([
      'MSP_ADMIN',
      'MSP_TECHNICIAN',
    ]);
    expect(getOrganizationRoleOptions(actor, 'CLIENT')).toEqual([
      'CLIENT_ADMIN',
      'CLIENT_USER',
    ]);
  });

  it('CLIENT_ADMIN solo opera con CLIENT_USER sobre su CLIENT', () => {
    const actor = { platformRole: null, role: 'CLIENT_ADMIN' as const };

    expect(getOrganizationRoleOptions(actor, 'CLIENT')).toEqual([
      'CLIENT_USER',
    ]);
    expect(getOrganizationRoleOptions(actor, 'MSP')).toEqual([]);
  });

  it('devuelve una lista vacía para roles no administradores o sin sesión', () => {
    const technician = {
      platformRole: null,
      role: 'MSP_TECHNICIAN' as const,
    };
    const clientUser = { platformRole: null, role: 'CLIENT_USER' as const };
    const anonymous = { platformRole: null, role: null };

    for (const organizationType of organizationTypes) {
      expect(getOrganizationRoleOptions(technician, organizationType)).toEqual(
        [],
      );
      expect(getOrganizationRoleOptions(clientUser, organizationType)).toEqual(
        [],
      );
      expect(getOrganizationRoleOptions(anonymous, organizationType)).toEqual(
        [],
      );
    }
  });
});
