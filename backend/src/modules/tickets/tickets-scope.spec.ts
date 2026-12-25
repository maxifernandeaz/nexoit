import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Repository } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../common/types/auth-context.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
  TicketStatus,
} from '../../database/entities/enums.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { Ticket } from '../../database/entities/ticket.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { TicketsScopeService } from './tickets-scope.service.js';

function makeOrg(overrides: Partial<Organization>): Organization {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Org',
    slug: 'org',
    type: OrganizationType.CLIENT,
    status: OrganizationStatus.ACTIVE,
    mspId: '11111111-1111-4111-8111-111111111111',
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Organization;
}

function makeTicket(overrides: Partial<Ticket>): Ticket {
  return {
    id: '77777777-7777-4777-8777-777777777777',
    mspId: '11111111-1111-4111-8111-111111111111',
    organizationId: '22222222-2222-4222-8222-222222222222',
    ticketNumber: 1,
    code: 'TKT-0001',
    title: 'Ticket de prueba',
    description: 'Descripción',
    status: TicketStatus.OPEN,
    requesterId: null,
    assignedToId: null,
    deletedAt: null,
    ...overrides,
  } as Ticket;
}

describe('TicketsScopeService', () => {
  const mspId = '11111111-1111-4111-8111-111111111111';
  const clientAId = '22222222-2222-4222-8222-222222222222';
  const clientBId = '33333333-3333-4333-8333-333333333333';
  const otherMspId = '44444444-4444-4444-8444-444444444444';
  const otherClientId = '55555555-5555-4555-8555-555555555555';
  const userId = '66666666-6666-4666-8666-666666666666';
  const otherUserId = '88888888-8888-4888-8888-888888888888';
  const ticketId = '77777777-7777-4777-8777-777777777777';

  let orgFindOneMock: ReturnType<typeof vi.fn>;
  let orgFindMock: ReturnType<typeof vi.fn>;
  let ticketFindOneMock: ReturnType<typeof vi.fn>;
  let auditRecordMock: ReturnType<typeof vi.fn>;
  let service: TicketsScopeService;

  beforeEach(() => {
    orgFindOneMock = vi.fn();
    orgFindMock = vi.fn();
    ticketFindOneMock = vi.fn();
    auditRecordMock = vi.fn().mockResolvedValue(undefined);

    const orgRepo = {
      findOne: orgFindOneMock,
      find: orgFindMock,
    } as unknown as Repository<Organization>;
    const ticketRepo = {
      findOne: ticketFindOneMock,
    } as unknown as Repository<Ticket>;
    const auditService = {
      record: auditRecordMock,
    } as unknown as AuditService;

    service = new TicketsScopeService(orgRepo, ticketRepo, auditService);
  });

  describe('PLATFORM_ADMIN y contexto incompleto', () => {
    const platformAuth: AuthContext = {
      userId,
      sessionId: null,
      familyId: null,
      orgId: null,
      mspId: null,
      role: null,
      platformRole: Role.PLATFORM_ADMIN,
      sessionVersion: 0,
    };

    it('rechaza PLATFORM_ADMIN con 403 en mutación, listado y acceso a ticket sin auditar cross-tenant', async () => {
      await expect(
        service.resolveForMutation(platformAuth, clientAId, {
          requireActive: true,
        }),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.resolveForList(platformAuth, undefined, {}),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.resolveTicketAccess(platformAuth, ticketId, {
          requireActiveOrg: false,
        }),
      ).rejects.toThrow(ForbiddenException);

      expect(auditRecordMock).not.toHaveBeenCalled();
    });

    it('rechaza contexto sin orgId/role/mspId con 403', async () => {
      const incompleteAuth: AuthContext = {
        userId,
        sessionId: 'sess-1',
        familyId: 'fam-1',
        orgId: null,
        mspId: null,
        role: null,
        platformRole: null,
        sessionVersion: 0,
      };

      await expect(
        service.resolveForMutation(incompleteAuth, clientAId, {
          requireActive: true,
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('Sesión MSP (MSP_ADMIN / MSP_TECHNICIAN)', () => {
    const mspAdminAuth: AuthContext = {
      userId,
      sessionId: 'sess-1',
      familyId: 'fam-1',
      orgId: mspId,
      mspId,
      role: Role.MSP_ADMIN,
      platformRole: null,
      sessionVersion: 0,
    };

    const mspTechAuth: AuthContext = {
      ...mspAdminAuth,
      role: Role.MSP_TECHNICIAN,
    };

    it('exige organizationId en POST (400 si falta) y valida CLIENT ACTIVE del MSP', async () => {
      await expect(
        service.resolveForMutation(mspAdminAuth, undefined, {
          requireActive: true,
        }),
      ).rejects.toThrow(BadRequestException);

      const clientA = makeOrg({
        id: clientAId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId,
      });
      orgFindOneMock.mockResolvedValueOnce(clientA);

      await expect(
        service.resolveForMutation(mspTechAuth, clientAId, {
          requireActive: true,
        }),
      ).resolves.toEqual({
        actorRole: Role.MSP_TECHNICIAN,
        targetOrg: clientA,
      });
    });

    it('en listado sin organizationId agrega todas las CLIENT del MSP (incluidas SUSPENDED)', async () => {
      orgFindMock.mockResolvedValueOnce([{ id: clientAId }, { id: clientBId }]);

      const result = await service.resolveForList(mspTechAuth, undefined, {});
      expect(result).toEqual({
        actorRole: Role.MSP_TECHNICIAN,
        clientOrgIds: [clientAId, clientBId],
      });
      expect(orgFindMock).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { mspId, type: OrganizationType.CLIENT },
          withDeleted: false,
        }),
      );
    });

    it('responde 404 y audita auth.cross_tenant_denied cuando la CLIENT o el Ticket pertenecen a otra MSP', async () => {
      orgFindOneMock.mockResolvedValueOnce(
        makeOrg({
          id: otherClientId,
          type: OrganizationType.CLIENT,
          mspId: otherMspId,
        }),
      );

      await expect(
        service.resolveForList(
          mspAdminAuth,
          otherClientId,
          {},
          { method: 'GET' },
        ),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'Organization',
          entityId: otherClientId,
          organizationId: mspId,
        }),
      );

      auditRecordMock.mockClear();

      const foreignTicket = makeTicket({
        id: ticketId,
        mspId: otherMspId,
        organizationId: otherClientId,
        organization: makeOrg({
          id: otherClientId,
          type: OrganizationType.CLIENT,
          mspId: otherMspId,
        }),
      });
      ticketFindOneMock.mockResolvedValueOnce(foreignTicket);

      await expect(
        service.resolveTicketAccess(
          mspTechAuth,
          ticketId,
          { requireActiveOrg: false },
          { method: 'GET' },
        ),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'Ticket',
          entityId: ticketId,
          organizationId: mspId,
        }),
      );
    });

    it('permite lectura sobre CLIENT SUSPENDED pero bloquea mutación con 409', async () => {
      const suspendedOrg = makeOrg({
        id: clientAId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.SUSPENDED,
        mspId,
      });
      const ticketInSuspended = makeTicket({
        id: ticketId,
        mspId,
        organizationId: clientAId,
        organization: suspendedOrg,
      });

      ticketFindOneMock.mockResolvedValue(ticketInSuspended);

      await expect(
        service.resolveTicketAccess(mspTechAuth, ticketId, {
          requireActiveOrg: false,
        }),
      ).resolves.toBe(ticketInSuspended);

      await expect(
        service.resolveTicketAccess(mspAdminAuth, ticketId, {
          requireActiveOrg: true,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('responde 404 sin auditoría cross-tenant si el ticket no existe o fue eliminado', async () => {
      ticketFindOneMock.mockResolvedValueOnce(null);
      await expect(
        service.resolveTicketAccess(mspAdminAuth, ticketId, {
          requireActiveOrg: false,
        }),
      ).rejects.toThrow(NotFoundException);

      ticketFindOneMock.mockResolvedValueOnce(
        makeTicket({ deletedAt: new Date() }),
      );
      await expect(
        service.resolveTicketAccess(mspAdminAuth, ticketId, {
          requireActiveOrg: false,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).not.toHaveBeenCalled();
    });
  });

  describe('Sesión CLIENT (CLIENT_ADMIN / CLIENT_USER)', () => {
    const clientAdminAuth: AuthContext = {
      userId,
      sessionId: 'sess-2',
      familyId: 'fam-2',
      orgId: clientAId,
      mspId,
      role: Role.CLIENT_ADMIN,
      platformRole: null,
      sessionVersion: 0,
    };

    const clientUserAuth: AuthContext = {
      ...clientAdminAuth,
      role: Role.CLIENT_USER,
    };

    it('responde 404 y audita auth.cross_tenant_denied si se solicita otra organización o un ticket de otro tenant', async () => {
      await expect(
        service.resolveForMutation(clientAdminAuth, clientBId, {
          requireActive: true,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'Organization',
          entityId: clientBId,
          organizationId: clientAId,
        }),
      );

      auditRecordMock.mockClear();

      ticketFindOneMock.mockResolvedValueOnce(
        makeTicket({
          id: ticketId,
          mspId,
          organizationId: clientBId,
          organization: makeOrg({ id: clientBId, mspId }),
        }),
      );

      await expect(
        service.resolveTicketAccess(clientUserAuth, ticketId, {
          requireActiveOrg: false,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(auditRecordMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'auth.cross_tenant_denied',
          entityType: 'Ticket',
          entityId: ticketId,
          organizationId: clientAId,
        }),
      );
    });

    it('restringe CLIENT_USER a tickets propios (403 intra-tenant sin auditar cross-tenant) mientras CLIENT_ADMIN ve todos los de su CLIENT', async () => {
      const clientA = makeOrg({
        id: clientAId,
        type: OrganizationType.CLIENT,
        status: OrganizationStatus.ACTIVE,
        mspId,
      });

      const otherUserTicket = makeTicket({
        id: ticketId,
        mspId,
        organizationId: clientAId,
        requesterId: otherUserId,
        organization: clientA,
      });

      const unassignedRequesterTicket = makeTicket({
        id: ticketId,
        mspId,
        organizationId: clientAId,
        requesterId: null,
        organization: clientA,
      });

      const ownTicket = makeTicket({
        id: ticketId,
        mspId,
        organizationId: clientAId,
        requesterId: userId,
        organization: clientA,
      });

      ticketFindOneMock.mockResolvedValueOnce(otherUserTicket);
      await expect(
        service.resolveTicketAccess(clientUserAuth, ticketId, {
          requireActiveOrg: false,
        }),
      ).rejects.toThrow(ForbiddenException);

      ticketFindOneMock.mockResolvedValueOnce(unassignedRequesterTicket);
      await expect(
        service.resolveTicketAccess(clientUserAuth, ticketId, {
          requireActiveOrg: false,
        }),
      ).rejects.toThrow(ForbiddenException);

      expect(auditRecordMock).not.toHaveBeenCalled();

      ticketFindOneMock.mockResolvedValueOnce(ownTicket);
      await expect(
        service.resolveTicketAccess(clientUserAuth, ticketId, {
          requireActiveOrg: false,
        }),
      ).resolves.toBe(ownTicket);

      ticketFindOneMock.mockResolvedValueOnce(unassignedRequesterTicket);
      await expect(
        service.resolveTicketAccess(clientAdminAuth, ticketId, {
          requireActiveOrg: false,
        }),
      ).resolves.toBe(unassignedRequesterTicket);
    });

    it('assertListRequesterFilter rechaza con 403 si CLIENT_USER filtra por requesterId ajeno', () => {
      expect(() =>
        service.assertListRequesterFilter(clientUserAuth, otherUserId),
      ).toThrow(ForbiddenException);

      expect(() =>
        service.assertListRequesterFilter(clientUserAuth, userId),
      ).not.toThrow();

      expect(() =>
        service.assertListRequesterFilter(clientUserAuth, undefined),
      ).not.toThrow();

      expect(() =>
        service.assertListRequesterFilter(clientAdminAuth, otherUserId),
      ).not.toThrow();
    });
  });
});
