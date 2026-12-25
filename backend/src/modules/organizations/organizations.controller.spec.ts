import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import type { AuthContext } from '../../common/types/auth-context.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Organization } from '../../database/entities/organization.entity.js';
import type { CreateOrganizationDto } from './dto/create-organization.dto.js';
import type { ListOrganizationsQueryDto } from './dto/list-organizations-query.dto.js';
import type { UpdateOrganizationDto } from './dto/update-organization.dto.js';
import { OrganizationsController } from './organizations.controller.js';
import {
  OrganizationActor,
  OrganizationsService,
} from './organizations.service.js';

describe('OrganizationsController', () => {
  let controller: OrganizationsController;
  let service: Partial<OrganizationsService>;

  beforeEach(() => {
    service = {
      deriveActor: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      suspend: vi.fn(),
      reactivate: vi.fn(),
      list: vi.fn(),
      resolveTarget: vi.fn(),
      toResponseDto: vi.fn(),
    };
    controller = new OrganizationsController(service as OrganizationsService);
  });

  const mockAuthContext: AuthContext = {
    userId: 'admin-1',
    sessionId: 'session-1',
    familyId: 'family-1',
    orgId: null,
    mspId: null,
    role: null,
    platformRole: Role.PLATFORM_ADMIN,
    sessionVersion: 1,
  };

  const mockActor: OrganizationActor = {
    mode: 'PLATFORM',
    userId: 'admin-1',
  };

  it('create debe derivar el actor y delegar en service.create con sessionVersion y context', async () => {
    const dto: CreateOrganizationDto = {
      name: 'Acme Soporte',
      slug: 'acme-soporte',
    };
    const expectedResponse = {
      id: '123e4567-e89b-12d3-a456-426614174000',
      name: 'Acme Soporte',
      slug: 'acme-soporte',
      type: OrganizationType.MSP,
      status: OrganizationStatus.ACTIVE,
      mspId: null,
      createdAt: '2026-11-23T12:00:00.000Z',
      updatedAt: '2026-11-23T12:00:00.000Z',
    };

    (service.deriveActor as ReturnType<typeof vi.fn>).mockReturnValue(
      mockActor,
    );
    (service.create as ReturnType<typeof vi.fn>).mockResolvedValue(
      expectedResponse,
    );

    const req = {
      ip: '127.0.0.1',
      get: vi.fn().mockReturnValue('VitestAgent'),
      method: 'POST',
    } as unknown as Request;

    const result = await controller.create(mockAuthContext, dto, req);

    expect(service.deriveActor).toHaveBeenCalledWith(mockAuthContext);
    expect(service.create).toHaveBeenCalledWith(
      mockActor,
      dto,
      mockAuthContext.sessionVersion,
      {
        ipAddress: '127.0.0.1',
        userAgent: 'VitestAgent',
        method: 'POST',
      },
    );
    expect(result).toEqual(expectedResponse);
  });

  it('list debe derivar el actor y delegar en service.list', async () => {
    const query: ListOrganizationsQueryDto = { page: 1, limit: 20 };
    const expectedResponse = {
      items: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    };

    (service.deriveActor as ReturnType<typeof vi.fn>).mockReturnValue(
      mockActor,
    );
    (service.list as ReturnType<typeof vi.fn>).mockResolvedValue(
      expectedResponse,
    );

    const result = await controller.list(mockAuthContext, query);

    expect(service.deriveActor).toHaveBeenCalledWith(mockAuthContext);
    expect(service.list).toHaveBeenCalledWith(mockActor, query);
    expect(result).toEqual(expectedResponse);
  });

  it('findOne debe derivar el actor, resolver el objetivo y retornar toResponseDto', async () => {
    const targetId = '123e4567-e89b-12d3-a456-426614174000';
    const mockTarget = {
      id: targetId,
      name: 'Acme Test',
      slug: 'acme-test',
      type: OrganizationType.MSP,
      status: OrganizationStatus.ACTIVE,
      mspId: null,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as Organization;

    const mockDto = {
      id: targetId,
      name: 'Acme Test',
      slug: 'acme-test',
      type: OrganizationType.MSP,
      status: OrganizationStatus.ACTIVE,
      mspId: null,
      createdAt: '2026-11-23T12:00:00.000Z',
      updatedAt: '2026-11-23T12:00:00.000Z',
    };

    (service.deriveActor as ReturnType<typeof vi.fn>).mockReturnValue(
      mockActor,
    );
    (service.resolveTarget as ReturnType<typeof vi.fn>).mockResolvedValue(
      mockTarget,
    );
    (service.toResponseDto as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDto,
    );

    const req = {
      ip: '127.0.0.1',
      get: vi.fn().mockReturnValue('VitestAgent'),
      method: 'GET',
    } as unknown as Request;

    const result = await controller.findOne(mockAuthContext, targetId, req);

    expect(service.deriveActor).toHaveBeenCalledWith(mockAuthContext);
    expect(service.resolveTarget).toHaveBeenCalledWith(mockActor, targetId, {
      ipAddress: '127.0.0.1',
      userAgent: 'VitestAgent',
      method: 'GET',
    });
    expect(service.toResponseDto).toHaveBeenCalledWith(mockTarget);
    expect(result).toEqual(mockDto);
  });

  it('update debe derivar el actor y delegar en service.update con id, dto, sessionVersion y context', async () => {
    const targetId = '123e4567-e89b-12d3-a456-426614174000';
    const dto: UpdateOrganizationDto = {
      name: 'Acme Soporte Sur',
    };
    const expectedResponse = {
      id: targetId,
      name: 'Acme Soporte Sur',
      slug: 'acme-soporte',
      type: OrganizationType.MSP,
      status: OrganizationStatus.ACTIVE,
      mspId: null,
      createdAt: '2026-11-23T12:00:00.000Z',
      updatedAt: '2026-11-24T12:00:00.000Z',
    };

    (service.deriveActor as ReturnType<typeof vi.fn>).mockReturnValue(
      mockActor,
    );
    (service.update as ReturnType<typeof vi.fn>).mockResolvedValue(
      expectedResponse,
    );

    const req = {
      ip: '127.0.0.1',
      get: vi.fn().mockReturnValue('VitestAgent'),
      method: 'PATCH',
    } as unknown as Request;

    const result = await controller.update(mockAuthContext, targetId, dto, req);

    expect(service.deriveActor).toHaveBeenCalledWith(mockAuthContext);
    expect(service.update).toHaveBeenCalledWith(
      mockActor,
      targetId,
      dto,
      mockAuthContext.sessionVersion,
      {
        ipAddress: '127.0.0.1',
        userAgent: 'VitestAgent',
        method: 'PATCH',
      },
    );
    expect(result).toEqual(expectedResponse);
  });

  it('suspend debe derivar el actor y delegar en service.suspend con id, sessionVersion y context', async () => {
    const targetId = '123e4567-e89b-12d3-a456-426614174000';
    const expectedResponse = {
      id: targetId,
      name: 'Client Test',
      slug: 'client-test',
      type: OrganizationType.CLIENT,
      status: OrganizationStatus.SUSPENDED,
      mspId: 'msp-1',
      createdAt: '2026-11-23T12:00:00.000Z',
      updatedAt: '2026-11-24T12:00:00.000Z',
    };

    (service.deriveActor as ReturnType<typeof vi.fn>).mockReturnValue(
      mockActor,
    );
    (service.suspend as ReturnType<typeof vi.fn>).mockResolvedValue(
      expectedResponse,
    );

    const req = {
      ip: '127.0.0.1',
      get: vi.fn().mockReturnValue('VitestAgent'),
      method: 'POST',
    } as unknown as Request;

    const result = await controller.suspend(mockAuthContext, targetId, req);

    expect(service.deriveActor).toHaveBeenCalledWith(mockAuthContext);
    expect(service.suspend).toHaveBeenCalledWith(
      mockActor,
      targetId,
      mockAuthContext.sessionVersion,
      {
        ipAddress: '127.0.0.1',
        userAgent: 'VitestAgent',
        method: 'POST',
      },
    );
    expect(result).toEqual(expectedResponse);
  });

  it('reactivate debe derivar el actor y delegar en service.reactivate con id, sessionVersion y context', async () => {
    const targetId = '123e4567-e89b-12d3-a456-426614174000';
    const expectedResponse = {
      id: targetId,
      name: 'Client Test',
      slug: 'client-test',
      type: OrganizationType.CLIENT,
      status: OrganizationStatus.ACTIVE,
      mspId: 'msp-1',
      createdAt: '2026-11-23T12:00:00.000Z',
      updatedAt: '2026-11-25T00:00:00.000Z',
    };

    (service.deriveActor as ReturnType<typeof vi.fn>).mockReturnValue(
      mockActor,
    );
    (service.reactivate as ReturnType<typeof vi.fn>).mockResolvedValue(
      expectedResponse,
    );

    const req = {
      ip: '127.0.0.1',
      get: vi.fn().mockReturnValue('VitestAgent'),
      method: 'POST',
    } as unknown as Request;

    const result = await controller.reactivate(mockAuthContext, targetId, req);

    expect(service.deriveActor).toHaveBeenCalledWith(mockAuthContext);
    expect(service.reactivate).toHaveBeenCalledWith(
      mockActor,
      targetId,
      mockAuthContext.sessionVersion,
      {
        ipAddress: '127.0.0.1',
        userAgent: 'VitestAgent',
        method: 'POST',
      },
    );
    expect(result).toEqual(expectedResponse);
  });
});
