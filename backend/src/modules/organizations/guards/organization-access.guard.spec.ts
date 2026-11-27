import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthContext } from '../../../common/types/auth-context.js';
import { Role } from '../../../database/entities/enums.js';
import { ACCESS_DENIED_MESSAGE } from '../organizations.constants.js';
import { OrganizationAccessGuard } from './organization-access.guard.js';

describe('OrganizationAccessGuard', () => {
  let guard: OrganizationAccessGuard;

  beforeEach(() => {
    guard = new OrganizationAccessGuard();
  });

  function createMockContext(
    authContext?: AuthContext,
  ): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ authContext }),
      }),
    } as unknown as ExecutionContext;
  }

  it('debe lanzar ForbiddenException (403) si no existe authContext', () => {
    const context = createMockContext(undefined);

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    try {
      guard.canActivate(context);
    } catch (err) {
      const error = err as ForbiddenException;
      expect(error.getStatus()).toBe(403);
      expect(error.getResponse()).toEqual({
        statusCode: 403,
        message: ACCESS_DENIED_MESSAGE,
      });
    }
  });

  it('debe permitir acceso en modo PLATFORM (PLATFORM_ADMIN, orgId=null, mspId=null, role=null)', () => {
    const authContext: AuthContext = {
      userId: 'user-1',
      sessionId: 'session-1',
      familyId: 'family-1',
      orgId: null,
      mspId: null,
      role: null,
      platformRole: Role.PLATFORM_ADMIN,
      sessionVersion: 1,
    };
    const context = createMockContext(authContext);

    expect(guard.canActivate(context)).toBe(true);
  });

  it('debe permitir acceso en modo MSP (MSP_ADMIN, orgId=mspId, platformRole=null)', () => {
    const authContext: AuthContext = {
      userId: 'user-2',
      sessionId: 'session-2',
      familyId: 'family-2',
      orgId: 'msp-org-1',
      mspId: 'msp-org-1',
      role: Role.MSP_ADMIN,
      platformRole: null,
      sessionVersion: 1,
    };
    const context = createMockContext(authContext);

    expect(guard.canActivate(context)).toBe(true);
  });

  it('debe denegar acceso (403) si MSP_ADMIN tiene orgId !== mspId (contexto CLIENT seleccionado)', () => {
    const authContext: AuthContext = {
      userId: 'user-2',
      sessionId: 'session-2',
      familyId: 'family-2',
      orgId: 'client-org-1',
      mspId: 'msp-org-1',
      role: Role.MSP_ADMIN,
      platformRole: null,
      sessionVersion: 1,
    };
    const context = createMockContext(authContext);

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('debe denegar acceso (403) a otros roles como MSP_TECHNICIAN, CLIENT_ADMIN y CLIENT_USER', () => {
    const rolesToTest = [
      Role.MSP_TECHNICIAN,
      Role.CLIENT_ADMIN,
      Role.CLIENT_USER,
    ];

    for (const role of rolesToTest) {
      const authContext: AuthContext = {
        userId: 'user-test',
        sessionId: 'session-test',
        familyId: 'family-test',
        orgId: 'org-1',
        mspId: 'org-1',
        role,
        platformRole: null,
        sessionVersion: 1,
      };
      const context = createMockContext(authContext);

      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    }
  });

  it('debe denegar acceso (403) a PLATFORM_ADMIN si tiene organización seleccionada', () => {
    const authContext: AuthContext = {
      userId: 'user-admin',
      sessionId: 'session-admin',
      familyId: 'family-admin',
      orgId: 'org-1',
      mspId: 'org-1',
      role: null,
      platformRole: Role.PLATFORM_ADMIN,
      sessionVersion: 1,
    };
    const context = createMockContext(authContext);

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });
});
