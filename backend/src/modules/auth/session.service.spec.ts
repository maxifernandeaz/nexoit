import { describe, expect, it, vi } from 'vitest';
import { EntityManager, Repository } from 'typeorm';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { SessionService } from './session.service.js';

describe('SessionService', () => {
  const createMockUserRepo = (user: User | null = null) =>
    ({
      findOne: vi.fn().mockResolvedValue(user),
    }) as unknown as Repository<User>;

  const createMockOrgRepo = (
    org: Organization | null = null,
    clientOrgs: Organization[] = org && org.type === OrganizationType.CLIENT
      ? [org]
      : [],
  ) =>
    ({
      findOne: vi.fn().mockResolvedValue(org),
      find: vi.fn().mockResolvedValue(clientOrgs),
    }) as unknown as Repository<Organization>;

  const createMockMembershipRepo = (memberships: Membership[] = []) =>
    ({
      find: vi.fn().mockResolvedValue(memberships),
      findOne: vi.fn().mockImplementation((query) => {
        const found = memberships.find((m) => {
          const matchUser = m.userId === query.where.userId;
          const matchOrg = m.organizationId === query.where.organizationId;
          const matchActive =
            query.where.isActive === undefined ||
            m.isActive === query.where.isActive;
          return matchUser && matchOrg && matchActive;
        });
        return Promise.resolve(found ?? null);
      }),
    }) as unknown as Repository<Membership>;

  const normalUser: User = {
    id: 'user-1',
    email: 'user@example.com',
    fullName: 'Normal User',
    passwordHash: 'hash',
    platformRole: null,
    isActive: true,
    sessionVersion: 0,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    memberships: [],
    sentInvitations: [],
    refreshTokens: [],
    auditLogs: [],
    assignedAssets: [],
    createdTickets: [],
    requestedTickets: [],
    assignedTickets: [],
    ticketComments: [],
    createdMaintenanceTasks: [],
    assignedMaintenanceTasks: [],
  };

  const platformAdminUser: User = {
    ...normalUser,
    id: 'platform-admin-1',
    platformRole: Role.PLATFORM_ADMIN,
  };

  const mspOrg: Organization = {
    id: 'msp-org-1',
    name: 'MSP Central',
    slug: 'msp-central',
    type: OrganizationType.MSP,
    status: OrganizationStatus.ACTIVE,
    mspId: null,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    msp: null,
    clients: [],
    memberships: [],
    invitations: [],
    refreshTokens: [],
    auditLogs: [],
    assets: [],
    tickets: [],
    maintenanceTasks: [],
  };

  const clientOrg: Organization = {
    id: 'client-org-1',
    name: 'Client Alpha',
    slug: 'client-alpha',
    type: OrganizationType.CLIENT,
    status: OrganizationStatus.ACTIVE,
    mspId: 'msp-org-1',
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    msp: mspOrg,
    clients: [],
    memberships: [],
    invitations: [],
    refreshTokens: [],
    auditLogs: [],
    assets: [],
    tickets: [],
    maintenanceTasks: [],
  };

  describe('Precedencia de Membership (Cuatro ejemplos de la Spec 01)', () => {
    it('Ejemplo 1: MSP_ADMIN + CLIENT_USER en una CLIENT de esa MSP -> rol efectivo MSP_ADMIN', async () => {
      const membershipMsp: Membership = {
        id: 'm-1',
        userId: normalUser.id,
        organizationId: mspOrg.id,
        role: Role.MSP_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: mspOrg,
      };

      const membershipClient: Membership = {
        id: 'm-2',
        userId: normalUser.id,
        organizationId: clientOrg.id,
        role: Role.CLIENT_USER,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: clientOrg,
      };

      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo(clientOrg);
      const membershipRepo = createMockMembershipRepo([
        membershipMsp,
        membershipClient,
      ]);

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      // 1. En getSelectableOrganizations
      const options = await service.getSelectableOrganizations(normalUser);
      const clientOption = options.find((o) => o.id === clientOrg.id);
      expect(clientOption).toBeDefined();
      expect(clientOption?.role).toBe(Role.MSP_ADMIN);
      expect(clientOption?.mspId).toBe(mspOrg.id);
      // Sin duplicados: la client aparece una sola vez
      expect(options.filter((o) => o.id === clientOrg.id)).toHaveLength(1);

      // 2. En resolveEffectiveContext
      const context = await service.resolveEffectiveContext(
        normalUser.id,
        clientOrg.id,
      );
      expect(context).toEqual({
        orgId: clientOrg.id,
        mspId: mspOrg.id,
        role: Role.MSP_ADMIN,
      });
    });

    it('Ejemplo 2: MSP_TECHNICIAN + CLIENT_ADMIN en una CLIENT de esa MSP -> rol efectivo MSP_TECHNICIAN', async () => {
      const membershipMsp: Membership = {
        id: 'm-1',
        userId: normalUser.id,
        organizationId: mspOrg.id,
        role: Role.MSP_TECHNICIAN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: mspOrg,
      };

      const membershipClient: Membership = {
        id: 'm-2',
        userId: normalUser.id,
        organizationId: clientOrg.id,
        role: Role.CLIENT_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: clientOrg,
      };

      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo(clientOrg);
      const membershipRepo = createMockMembershipRepo([
        membershipMsp,
        membershipClient,
      ]);

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      const options = await service.getSelectableOrganizations(normalUser);
      const clientOption = options.find((o) => o.id === clientOrg.id);
      expect(clientOption?.role).toBe(Role.MSP_TECHNICIAN);

      const context = await service.resolveEffectiveContext(
        normalUser.id,
        clientOrg.id,
      );
      expect(context?.role).toBe(Role.MSP_TECHNICIAN);
    });

    it('Ejemplo 3: Sin Membership MSP + CLIENT_ADMIN -> rol efectivo CLIENT_ADMIN', async () => {
      const membershipClient: Membership = {
        id: 'm-2',
        userId: normalUser.id,
        organizationId: clientOrg.id,
        role: Role.CLIENT_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: clientOrg,
      };

      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo(clientOrg);
      const membershipRepo = createMockMembershipRepo([membershipClient]);

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      const options = await service.getSelectableOrganizations(normalUser);
      const clientOption = options.find((o) => o.id === clientOrg.id);
      expect(clientOption?.role).toBe(Role.CLIENT_ADMIN);

      const context = await service.resolveEffectiveContext(
        normalUser.id,
        clientOrg.id,
      );
      expect(context?.role).toBe(Role.CLIENT_ADMIN);
    });

    it('Ejemplo 4: Sin Membership MSP + CLIENT_USER -> rol efectivo CLIENT_USER', async () => {
      const membershipClient: Membership = {
        id: 'm-2',
        userId: normalUser.id,
        organizationId: clientOrg.id,
        role: Role.CLIENT_USER,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: clientOrg,
      };

      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo(clientOrg);
      const membershipRepo = createMockMembershipRepo([membershipClient]);

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      const options = await service.getSelectableOrganizations(normalUser);
      const clientOption = options.find((o) => o.id === clientOrg.id);
      expect(clientOption?.role).toBe(Role.CLIENT_USER);

      const context = await service.resolveEffectiveContext(
        normalUser.id,
        clientOrg.id,
      );
      expect(context?.role).toBe(Role.CLIENT_USER);
    });

    it('una membresía MSP en OTRA MSP no otorga acceso ni precedencia sobre la CLIENT', async () => {
      const otherMspOrg: Organization = {
        ...mspOrg,
        id: 'other-msp-99',
      };
      const membershipOtherMsp: Membership = {
        id: 'm-99',
        userId: normalUser.id,
        organizationId: otherMspOrg.id,
        role: Role.MSP_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: otherMspOrg,
      };

      const membershipClient: Membership = {
        id: 'm-2',
        userId: normalUser.id,
        organizationId: clientOrg.id,
        role: Role.CLIENT_USER,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: clientOrg,
      };

      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo(clientOrg);
      const membershipRepo = createMockMembershipRepo([
        membershipOtherMsp,
        membershipClient,
      ]);

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      const options = await service.getSelectableOrganizations(normalUser);
      const clientOption = options.find((o) => o.id === clientOrg.id);
      // Mantiene su rol CLIENT_USER porque la membresía MSP no es de su mspId
      expect(clientOption?.role).toBe(Role.CLIENT_USER);

      const context = await service.resolveEffectiveContext(
        normalUser.id,
        clientOrg.id,
      );
      expect(context?.role).toBe(Role.CLIENT_USER);
    });
  });

  describe('getSelectableOrganizations - Excepciones y exclusiones', () => {
    it('debe devolver [] si el usuario tiene platformRole = PLATFORM_ADMIN', async () => {
      const membershipMsp: Membership = {
        id: 'm-1',
        userId: platformAdminUser.id,
        organizationId: mspOrg.id,
        role: Role.MSP_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: platformAdminUser,
        organization: mspOrg,
      };

      const userRepo = createMockUserRepo(platformAdminUser);
      const orgRepo = createMockOrgRepo();
      const membershipRepo = createMockMembershipRepo([membershipMsp]);

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      const options =
        await service.getSelectableOrganizations(platformAdminUser);
      expect(options).toEqual([]);
    });

    it('debe devolver [] si el usuario no tiene ninguna membresía activa', async () => {
      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo();
      const membershipRepo = createMockMembershipRepo([]);

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      const options = await service.getSelectableOrganizations(normalUser);
      expect(options).toEqual([]);
    });

    it('debe devolver [] si el usuario está inactivo o eliminado lógicamente', async () => {
      const inactiveUser: User = { ...normalUser, isActive: false };
      const userRepo = createMockUserRepo(inactiveUser);
      const membershipRepo = createMockMembershipRepo([
        {
          id: 'm-1',
          userId: inactiveUser.id,
          organizationId: mspOrg.id,
          role: Role.MSP_ADMIN,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
          user: inactiveUser,
          organization: mspOrg,
        },
      ]);
      const service = new SessionService(
        userRepo,
        createMockOrgRepo(),
        membershipRepo,
      );

      expect(await service.getSelectableOrganizations(inactiveUser)).toEqual([]);

      const deletedUser: User = {
        ...normalUser,
        deletedAt: new Date(),
      };
      expect(await service.getSelectableOrganizations(deletedUser)).toEqual([]);
    });

    it('debe excluir organizaciones suspendidas o eliminadas lógicamente', async () => {
      const suspendedMsp: Organization = {
        ...mspOrg,
        status: OrganizationStatus.SUSPENDED,
      };

      const deletedMsp: Organization = {
        ...mspOrg,
        id: 'deleted-msp-id',
        deletedAt: new Date(),
      };

      const membershipSuspended: Membership = {
        id: 'm-s',
        userId: normalUser.id,
        organizationId: suspendedMsp.id,
        role: Role.MSP_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: suspendedMsp,
      };

      const membershipDeleted: Membership = {
        id: 'm-d',
        userId: normalUser.id,
        organizationId: deletedMsp.id,
        role: Role.MSP_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: deletedMsp,
      };

      const userRepo = createMockUserRepo(normalUser);
      const membershipRepo = createMockMembershipRepo([
        membershipSuspended,
        membershipDeleted,
      ]);

      const service = new SessionService(
        userRepo,
        createMockOrgRepo(),
        membershipRepo,
      );

      const options = await service.getSelectableOrganizations(normalUser);
      expect(options).toEqual([]);
    });

    it('debe excluir organizaciones CLIENT si su MSP padre está suspendida o eliminada', async () => {
      const suspendedParentMsp: Organization = {
        ...mspOrg,
        status: OrganizationStatus.SUSPENDED,
      };

      const clientWithSuspendedMsp: Organization = {
        ...clientOrg,
        msp: suspendedParentMsp,
      };

      const membershipClient: Membership = {
        id: 'm-c',
        userId: normalUser.id,
        organizationId: clientWithSuspendedMsp.id,
        role: Role.CLIENT_USER,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: clientWithSuspendedMsp,
      };

      const userRepo = createMockUserRepo(normalUser);
      const membershipRepo = createMockMembershipRepo([membershipClient]);

      const service = new SessionService(
        userRepo,
        createMockOrgRepo(),
        membershipRepo,
      );

      const options = await service.getSelectableOrganizations(normalUser);
      expect(options).toEqual([]);
    });

    it('debe aceptar userId como string y buscar al usuario en la base de datos', async () => {
      const membershipMsp: Membership = {
        id: 'm-1',
        userId: normalUser.id,
        organizationId: mspOrg.id,
        role: Role.MSP_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: mspOrg,
      };

      const userRepo = createMockUserRepo(normalUser);
      const membershipRepo = createMockMembershipRepo([membershipMsp]);

      const service = new SessionService(
        userRepo,
        createMockOrgRepo(),
        membershipRepo,
      );

      const options = await service.getSelectableOrganizations(normalUser.id);
      expect(userRepo.findOne).toHaveBeenCalledWith({
        where: { id: normalUser.id },
        withDeleted: false,
      });
      expect(options).toHaveLength(1);
      expect(options[0].id).toBe(mspOrg.id);
      expect(options[0].mspId).toBe(mspOrg.id); // derivación canónica MSP
    });
  });

  describe('resolveEffectiveContext', () => {
    it('debe devolver null si el usuario es PLATFORM_ADMIN', async () => {
      const userRepo = createMockUserRepo(platformAdminUser);
      const service = new SessionService(
        userRepo,
        createMockOrgRepo(mspOrg),
        createMockMembershipRepo(),
      );

      const res = await service.resolveEffectiveContext(
        platformAdminUser.id,
        mspOrg.id,
      );
      expect(res).toBeNull();
    });

    it('debe devolver null si la organización objetivo no existe o está suspendida', async () => {
      const suspendedOrg: Organization = {
        ...mspOrg,
        status: OrganizationStatus.SUSPENDED,
      };
      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo(suspendedOrg);

      const service = new SessionService(
        userRepo,
        orgRepo,
        createMockMembershipRepo(),
      );

      const res = await service.resolveEffectiveContext(
        normalUser.id,
        suspendedOrg.id,
      );
      expect(res).toBeNull();
    });

    it('debe devolver null si la organización es CLIENT y su MSP padre está suspendida', async () => {
      const clientWithSuspendedMsp: Organization = {
        ...clientOrg,
        msp: { ...mspOrg, status: OrganizationStatus.SUSPENDED },
      };
      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo(clientWithSuspendedMsp);

      const service = new SessionService(
        userRepo,
        orgRepo,
        createMockMembershipRepo(),
      );

      const res = await service.resolveEffectiveContext(
        normalUser.id,
        clientWithSuspendedMsp.id,
      );
      expect(res).toBeNull();
    });

    it('debe devolver null si el usuario no tiene ninguna membresía que cubra la organización', async () => {
      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo(clientOrg);
      const membershipRepo = createMockMembershipRepo([]); // Sin membresías

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      const res = await service.resolveEffectiveContext(
        normalUser.id,
        clientOrg.id,
      );
      expect(res).toBeNull();
    });

    it('debe resolver una organización MSP correctamente con derivación canónica', async () => {
      const membershipMsp: Membership = {
        id: 'm-1',
        userId: normalUser.id,
        organizationId: mspOrg.id,
        role: Role.MSP_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: mspOrg,
      };

      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo(mspOrg);
      const membershipRepo = createMockMembershipRepo([membershipMsp]);

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      const context = await service.resolveEffectiveContext(
        normalUser.id,
        mspOrg.id,
      );
      expect(context).toEqual({
        orgId: mspOrg.id,
        mspId: mspOrg.id, // Para MSP, mspId es el propio id
        role: Role.MSP_ADMIN,
      });
    });

    it('debe permitir a un usuario con membresía en la MSP operar sobre una CLIENT hija aunque no tenga membresía directa', async () => {
      const membershipMsp: Membership = {
        id: 'm-1',
        userId: normalUser.id,
        organizationId: mspOrg.id,
        role: Role.MSP_TECHNICIAN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: mspOrg,
      };

      // Solo tiene membresía en la MSP, no en clientOrg
      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo(clientOrg);
      const membershipRepo = createMockMembershipRepo([membershipMsp]);

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      const context = await service.resolveEffectiveContext(
        normalUser.id,
        clientOrg.id,
      );
      expect(context).toEqual({
        orgId: clientOrg.id,
        mspId: mspOrg.id,
        role: Role.MSP_TECHNICIAN,
      });
    });
  });

  describe('Uso de EntityManager opcional', () => {
    it('debe usar los repositorios del EntityManager si se provee', async () => {
      const txUserRepo = createMockUserRepo(normalUser);
      const txOrgRepo = createMockOrgRepo(mspOrg);
      const txMembershipRepo = createMockMembershipRepo([
        {
          id: 'm-1',
          userId: normalUser.id,
          organizationId: mspOrg.id,
          role: Role.MSP_ADMIN,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
          user: normalUser,
          organization: mspOrg,
        },
      ]);

      const mockManager = {
        getRepository: vi.fn().mockImplementation((entity) => {
          if (entity === User) return txUserRepo;
          if (entity === Organization) return txOrgRepo;
          if (entity === Membership) return txMembershipRepo;
          return null;
        }),
      } as unknown as EntityManager;

      const defaultUserRepo = createMockUserRepo(null);
      const defaultOrgRepo = createMockOrgRepo(null);
      const defaultMembershipRepo = createMockMembershipRepo([]);

      const service = new SessionService(
        defaultUserRepo,
        defaultOrgRepo,
        defaultMembershipRepo,
      );

      const context = await service.resolveEffectiveContext(
        normalUser.id,
        mspOrg.id,
        mockManager,
      );

      expect(mockManager.getRepository).toHaveBeenCalledWith(User);
      expect(mockManager.getRepository).toHaveBeenCalledWith(Organization);
      expect(mockManager.getRepository).toHaveBeenCalledWith(Membership);
      expect(context).toEqual({
        orgId: mspOrg.id,
        mspId: mspOrg.id,
        role: Role.MSP_ADMIN,
      });
      expect(defaultUserRepo.findOne).not.toHaveBeenCalled();
    });
  });

  describe('Corrección 3 — Inclusión de organizaciones CLIENT hijas de MSPs activas', () => {
    it('un usuario con membresía MSP_ADMIN o MSP_TECHNICIAN y sin membresía directa en una CLIENT hija recibe esa CLIENT en getSelectableOrganizations() con el rol de la MSP y el mspId correcto', async () => {
      const membershipMsp: Membership = {
        id: 'm-tech',
        userId: normalUser.id,
        organizationId: mspOrg.id,
        role: Role.MSP_TECHNICIAN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: mspOrg,
      };

      // El usuario SOLO tiene membresía en la MSP, no en clientOrg
      const userRepo = createMockUserRepo(normalUser);
      // orgRepo devuelve clientOrg cuando se consultan las hijas de mspOrg
      const orgRepo = createMockOrgRepo(null, [clientOrg]);
      const membershipRepo = createMockMembershipRepo([membershipMsp]);

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      const options = await service.getSelectableOrganizations(normalUser);

      // Debe incluir la MSP y la CLIENT hija
      expect(options).toHaveLength(2);

      const clientOption = options.find((o) => o.id === clientOrg.id);
      expect(clientOption).toBeDefined();
      expect(clientOption).toEqual({
        id: clientOrg.id,
        name: clientOrg.name,
        slug: clientOrg.slug,
        type: OrganizationType.CLIENT,
        mspId: mspOrg.id,
        role: Role.MSP_TECHNICIAN,
      });

      expect(orgRepo.find).toHaveBeenCalledWith({
        where: expect.objectContaining({
          type: OrganizationType.CLIENT,
          status: OrganizationStatus.ACTIVE,
        }),
        withDeleted: false,
      });
    });

    it('si esa CLIENT hija está suspendida o eliminada, no aparece aunque el usuario sea miembro de la MSP', async () => {
      const suspendedClient: Organization = {
        ...clientOrg,
        id: 'client-suspended',
        status: OrganizationStatus.SUSPENDED,
      };

      const deletedClient: Organization = {
        ...clientOrg,
        id: 'client-deleted',
        deletedAt: new Date(),
      };

      const membershipMsp: Membership = {
        id: 'm-admin',
        userId: normalUser.id,
        organizationId: mspOrg.id,
        role: Role.MSP_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: mspOrg,
      };

      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo(null, [
        suspendedClient,
        deletedClient,
      ]);
      const membershipRepo = createMockMembershipRepo([membershipMsp]);

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      const options = await service.getSelectableOrganizations(normalUser);

      // Solo debe aparecer la MSP, ninguna de las dos CLIENTs
      expect(options).toHaveLength(1);
      expect(options[0].id).toBe(mspOrg.id);
      expect(options.some((o) => o.id === suspendedClient.id)).toBe(false);
      expect(options.some((o) => o.id === deletedClient.id)).toBe(false);
    });

    it('si además existe membresía directa en esa CLIENT, aparece una única vez con el rol de la MSP (precedencia sin duplicados)', async () => {
      const membershipMsp: Membership = {
        id: 'm-msp',
        userId: normalUser.id,
        organizationId: mspOrg.id,
        role: Role.MSP_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: mspOrg,
      };

      const membershipDirectClient: Membership = {
        id: 'm-direct',
        userId: normalUser.id,
        organizationId: clientOrg.id,
        role: Role.CLIENT_USER, // rol directo inferior
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: clientOrg,
      };

      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo(null, [clientOrg]);
      const membershipRepo = createMockMembershipRepo([
        membershipMsp,
        membershipDirectClient,
      ]);

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      const options = await service.getSelectableOrganizations(normalUser);

      // La CLIENT debe aparecer exactamente una vez (sin duplicados)
      const clientMatches = options.filter((o) => o.id === clientOrg.id);
      expect(clientMatches).toHaveLength(1);

      // Con el rol de la MSP padre (MSP_ADMIN, no CLIENT_USER)
      expect(clientMatches[0].role).toBe(Role.MSP_ADMIN);
      expect(clientMatches[0].mspId).toBe(mspOrg.id);
    });
  });

  describe('Corrección 1 y 2 — Validación de rol directo CLIENT y relación CLIENT-MSP', () => {
    it('1. Una membresía directa CLIENT con rol MSP o PLATFORM_ADMIN no habilita la organización cuando no existe membresía MSP válida', async () => {
      const invalidRoles = [
        Role.MSP_ADMIN,
        Role.MSP_TECHNICIAN,
        Role.PLATFORM_ADMIN,
      ];

      for (const invalidRole of invalidRoles) {
        const membership: Membership = {
          id: `m-${invalidRole}`,
          userId: normalUser.id,
          organizationId: clientOrg.id,
          role: invalidRole,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
          user: normalUser,
          organization: clientOrg,
        };

        const userRepo = createMockUserRepo(normalUser);
        const orgRepo = createMockOrgRepo(clientOrg);
        const membershipRepo = createMockMembershipRepo([membership]);

        const service = new SessionService(userRepo, orgRepo, membershipRepo);

        const options = await service.getSelectableOrganizations(normalUser);
        expect(options).toEqual([]);

        const context = await service.resolveEffectiveContext(
          normalUser.id,
          clientOrg.id,
        );
        expect(context).toBeNull();
      }
    });

    it('2. Una organización CLIENT con mspId nulo es excluida en getSelectableOrganizations', async () => {
      const clientWithNullMspId: Organization = {
        ...clientOrg,
        id: 'client-null-msp-id',
        mspId: null,
      };

      // Caso A: membresía directa
      const directMembership: Membership = {
        id: 'm-direct',
        userId: normalUser.id,
        organizationId: clientWithNullMspId.id,
        role: Role.CLIENT_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: clientWithNullMspId,
      };

      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo(clientWithNullMspId);
      const membershipRepo = createMockMembershipRepo([directMembership]);

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      const options = await service.getSelectableOrganizations(normalUser);
      expect(options).toEqual([]);

      // Caso B: bloque de CLIENT hijas (si find devolviera una con mspId null)
      const mspMembership: Membership = {
        id: 'm-msp',
        userId: normalUser.id,
        organizationId: mspOrg.id,
        role: Role.MSP_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: mspOrg,
      };

      const orgRepoWithNullChild = createMockOrgRepo(null, [
        clientWithNullMspId,
      ]);
      const membershipRepoMsp = createMockMembershipRepo([mspMembership]);

      const serviceChild = new SessionService(
        userRepo,
        orgRepoWithNullChild,
        membershipRepoMsp,
      );

      const optionsChild =
        await serviceChild.getSelectableOrganizations(normalUser);
      // Solo debe aparecer la MSP, la CLIENT con mspId null debe ser excluida
      expect(optionsChild).toHaveLength(1);
      expect(optionsChild[0].id).toBe(mspOrg.id);
    });

    it('3. Una organización CLIENT cuyo msp.id no coincide con mspId es excluida en getSelectableOrganizations', async () => {
      const mismatchedMspOrg: Organization = {
        ...mspOrg,
        id: 'msp-different-id',
      };

      const clientWithMismatchedMsp: Organization = {
        ...clientOrg,
        id: 'client-mismatched',
        mspId: 'msp-org-1',
        msp: mismatchedMspOrg, // msp.id ('msp-different-id') !== mspId ('msp-org-1')
      };

      const directMembership: Membership = {
        id: 'm-direct',
        userId: normalUser.id,
        organizationId: clientWithMismatchedMsp.id,
        role: Role.CLIENT_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: clientWithMismatchedMsp,
      };

      const userRepo = createMockUserRepo(normalUser);
      const orgRepo = createMockOrgRepo(clientWithMismatchedMsp);
      const membershipRepo = createMockMembershipRepo([directMembership]);

      const service = new SessionService(userRepo, orgRepo, membershipRepo);

      const options = await service.getSelectableOrganizations(normalUser);
      expect(options).toEqual([]);
    });

    it('4. resolveEffectiveContext() devuelve null cuando mspId es nulo o msp.id no coincide con mspId', async () => {
      const clientWithNullMspId: Organization = {
        ...clientOrg,
        id: 'client-null-msp-id',
        mspId: null,
      };

      const mismatchedMspOrg: Organization = {
        ...mspOrg,
        id: 'msp-different-id',
      };

      const clientWithMismatchedMsp: Organization = {
        ...clientOrg,
        id: 'client-mismatched',
        mspId: 'msp-org-1',
        msp: mismatchedMspOrg,
      };

      const membershipNullMsp: Membership = {
        id: 'm-1',
        userId: normalUser.id,
        organizationId: clientWithNullMspId.id,
        role: Role.CLIENT_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: clientWithNullMspId,
      };

      const membershipMismatched: Membership = {
        id: 'm-2',
        userId: normalUser.id,
        organizationId: clientWithMismatchedMsp.id,
        role: Role.CLIENT_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: clientWithMismatchedMsp,
      };

      // Test mspId === null
      const serviceNullMsp = new SessionService(
        createMockUserRepo(normalUser),
        createMockOrgRepo(clientWithNullMspId),
        createMockMembershipRepo([membershipNullMsp]),
      );
      const resNull = await serviceNullMsp.resolveEffectiveContext(
        normalUser.id,
        clientWithNullMspId.id,
      );
      expect(resNull).toBeNull();

      // Test msp.id !== mspId
      const serviceMismatched = new SessionService(
        createMockUserRepo(normalUser),
        createMockOrgRepo(clientWithMismatchedMsp),
        createMockMembershipRepo([membershipMismatched]),
      );
      const resMismatched = await serviceMismatched.resolveEffectiveContext(
        normalUser.id,
        clientWithMismatchedMsp.id,
      );
      expect(resMismatched).toBeNull();
    });

    it('5. Confirmar que la precedencia MSP y la inclusión de CLIENT hijas siguen funcionando', async () => {
      const membershipMsp: Membership = {
        id: 'm-msp',
        userId: normalUser.id,
        organizationId: mspOrg.id,
        role: Role.MSP_ADMIN,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: mspOrg,
      };

      // Caso A: inclusión de CLIENT hija sin membresía directa
      const serviceInclusion = new SessionService(
        createMockUserRepo(normalUser),
        createMockOrgRepo(clientOrg, [clientOrg]),
        createMockMembershipRepo([membershipMsp]),
      );

      const optionsInclusion =
        await serviceInclusion.getSelectableOrganizations(normalUser);
      expect(optionsInclusion).toHaveLength(2);
      const childInclusion = optionsInclusion.find(
        (o) => o.id === clientOrg.id,
      );
      expect(childInclusion).toBeDefined();
      expect(childInclusion?.role).toBe(Role.MSP_ADMIN);
      expect(childInclusion?.mspId).toBe(mspOrg.id);

      const contextInclusion =
        await serviceInclusion.resolveEffectiveContext(
          normalUser.id,
          clientOrg.id,
        );
      expect(contextInclusion).toEqual({
        orgId: clientOrg.id,
        mspId: mspOrg.id,
        role: Role.MSP_ADMIN,
      });

      // Caso B: precedencia MSP prevalece sobre membresía directa CLIENT_USER
      const membershipClientDirect: Membership = {
        id: 'm-client-direct',
        userId: normalUser.id,
        organizationId: clientOrg.id,
        role: Role.CLIENT_USER,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        user: normalUser,
        organization: clientOrg,
      };

      const servicePrecedence = new SessionService(
        createMockUserRepo(normalUser),
        createMockOrgRepo(clientOrg, [clientOrg]),
        createMockMembershipRepo([membershipMsp, membershipClientDirect]),
      );

      const optionsPrecedence =
        await servicePrecedence.getSelectableOrganizations(normalUser);
      const clientPrecedence = optionsPrecedence.filter(
        (o) => o.id === clientOrg.id,
      );
      expect(clientPrecedence).toHaveLength(1);
      expect(clientPrecedence[0].role).toBe(Role.MSP_ADMIN);

      const contextPrecedence =
        await servicePrecedence.resolveEffectiveContext(
          normalUser.id,
          clientOrg.id,
        );
      expect(contextPrecedence).toEqual({
        orgId: clientOrg.id,
        mspId: mspOrg.id,
        role: Role.MSP_ADMIN,
      });
    });
  });

  describe('findUserForSessionValidation', () => {
    it('consulta User con withDeleted: false y el select mínimo exacto', async () => {
      const findOneMock = vi.fn().mockResolvedValue({
        id: 'user-123',
        isActive: true,
        deletedAt: null,
        sessionVersion: 2,
        platformRole: null,
        passwordHash: 'secret-hash',
        email: 'user@example.com',
      });
      const userRepo = { findOne: findOneMock } as unknown as Repository<User>;
      const service = new SessionService(
        userRepo,
        createMockOrgRepo(),
        createMockMembershipRepo(),
      );

      const result = await service.findUserForSessionValidation('user-123');

      expect(findOneMock).toHaveBeenCalledWith({
        select: {
          id: true,
          isActive: true,
          deletedAt: true,
          sessionVersion: true,
          platformRole: true,
        },
        where: { id: 'user-123' },
        withDeleted: false,
      });

      expect(result).toEqual({
        id: 'user-123',
        isActive: true,
        deletedAt: null,
        sessionVersion: 2,
        platformRole: null,
      });
      expect(result).not.toHaveProperty('passwordHash');
      expect(result).not.toHaveProperty('email');
    });

    it('retorna null cuando el usuario no existe', async () => {
      const findOneMock = vi.fn().mockResolvedValue(null);
      const userRepo = { findOne: findOneMock } as unknown as Repository<User>;
      const service = new SessionService(
        userRepo,
        createMockOrgRepo(),
        createMockMembershipRepo(),
      );

      const result = await service.findUserForSessionValidation('non-existent');

      expect(result).toBeNull();
    });
  });
});
