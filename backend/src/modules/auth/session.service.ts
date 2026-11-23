import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { User } from '../../database/entities/user.entity.js';

export type OrganizationOption = {
  id: string;
  name: string;
  slug: string;
  type: OrganizationType;
  mspId: string | null;
  role: Role;
};

export type EffectiveTenantContext = {
  orgId: string;
  mspId: string;
  role: Role;
};

export type SessionUserValidation = {
  id: string;
  isActive: boolean;
  deletedAt: Date | null;
  sessionVersion: number;
  platformRole: Role | null;
};

@Injectable()
export class SessionService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    @InjectRepository(Membership)
    private readonly membershipRepository: Repository<Membership>,
  ) {}

  async findUserForSessionValidation(
    userId: string,
  ): Promise<SessionUserValidation | null> {
    const user = await this.userRepository.findOne({
      select: {
        id: true,
        isActive: true,
        deletedAt: true,
        sessionVersion: true,
        platformRole: true,
      },
      where: { id: userId },
      withDeleted: false,
    });

    if (!user) {
      return null;
    }

    return {
      id: user.id,
      isActive: user.isActive,
      deletedAt: user.deletedAt,
      sessionVersion: user.sessionVersion,
      platformRole: user.platformRole,
    };
  }

  async getSelectableOrganizations(
    userOrUserId: User | string,
    manager?: EntityManager,
  ): Promise<OrganizationOption[]> {
    const userRepo = manager
      ? manager.getRepository(User)
      : this.userRepository;
    const orgRepo = manager
      ? manager.getRepository(Organization)
      : this.organizationRepository;
    const membershipRepo = manager
      ? manager.getRepository(Membership)
      : this.membershipRepository;

    let user: User | null;
    if (typeof userOrUserId === 'string') {
      user = await userRepo.findOne({
        where: { id: userOrUserId },
        withDeleted: false,
      });
    } else {
      user = userOrUserId;
    }

    if (!user || !user.isActive || user.deletedAt !== null) {
      return [];
    }

    // PLATFORM_ADMIN tiene un flujo de plataforma independiente y no tiene organizaciones de tenant
    if (user.platformRole === Role.PLATFORM_ADMIN) {
      return [];
    }

    const memberships = await membershipRepo.find({
      where: {
        userId: user.id,
        isActive: true,
      },
      relations: {
        organization: {
          msp: true,
        },
      },
    });

    if (memberships.length === 0) {
      return [];
    }

    // Mapear membresías activas del usuario en MSPs válidas
    const mspMembershipsByMspId = new Map<string, Membership>();
    for (const m of memberships) {
      const org = m.organization;
      if (
        org &&
        org.type === OrganizationType.MSP &&
        org.status === OrganizationStatus.ACTIVE &&
        org.deletedAt === null &&
        (m.role === Role.MSP_ADMIN || m.role === Role.MSP_TECHNICIAN)
      ) {
        mspMembershipsByMspId.set(org.id, m);
      }
    }

    const selectableMap = new Map<string, OrganizationOption>();

    // 1. Incluir las organizaciones MSP activas del usuario
    for (const [mspId, mspMembership] of mspMembershipsByMspId.entries()) {
      const org = mspMembership.organization;
      selectableMap.set(mspId, {
        id: org.id,
        name: org.name,
        slug: org.slug,
        type: OrganizationType.MSP,
        mspId: org.id, // Derivación canónica: para una MSP, mspId es su propio id
        role: mspMembership.role,
      });
    }

    // 2. Consultar e incluir organizaciones CLIENT hijas de las MSPs activas del usuario
    const activeMspIds = Array.from(mspMembershipsByMspId.keys());
    if (activeMspIds.length > 0) {
      const clientOrgs = await orgRepo.find({
        where: {
          mspId: In(activeMspIds),
          type: OrganizationType.CLIENT,
          status: OrganizationStatus.ACTIVE,
        },
        withDeleted: false,
      });

      for (const clientOrg of clientOrgs) {
        if (
          clientOrg.deletedAt !== null ||
          clientOrg.status !== OrganizationStatus.ACTIVE ||
          clientOrg.mspId === null
        ) {
          continue;
        }

        const parentMspMembership = mspMembershipsByMspId.get(clientOrg.mspId);
        if (parentMspMembership) {
          selectableMap.set(clientOrg.id, {
            id: clientOrg.id,
            name: clientOrg.name,
            slug: clientOrg.slug,
            type: OrganizationType.CLIENT,
            mspId: clientOrg.mspId,
            role: parentMspMembership.role, // Prevalece el rol de la MSP padre
          });
        }
      }
    }

    // 3. Procesar membresías directas en organizaciones CLIENT
    for (const m of memberships) {
      const org = m.organization;
      if (
        !org ||
        org.type !== OrganizationType.CLIENT ||
        org.deletedAt !== null ||
        org.status !== OrganizationStatus.ACTIVE
      ) {
        continue;
      }

      // Si ya fue agregada por la MSP padre, prevalece el rol de la MSP y se evita duplicar
      if (selectableMap.has(org.id)) {
        continue;
      }

      // Validar explícitamente que mspId !== null
      if (org.mspId === null) {
        continue;
      }

      // La MSP padre debe existir, no estar eliminada y estar activa, y coincidir con org.mspId
      const msp = org.msp;
      if (
        !msp ||
        msp.deletedAt !== null ||
        msp.status !== OrganizationStatus.ACTIVE ||
        msp.type !== OrganizationType.MSP ||
        msp.id !== org.mspId
      ) {
        continue;
      }

      // Precedencia de Membership: si el usuario tiene membresía en la MSP dueña, prevalece su rol MSP
      const parentMspMembership = mspMembershipsByMspId.get(org.mspId);
      if (!parentMspMembership) {
        // Si no existe una membresía MSP válida para la MSP propietaria, aceptar únicamente Role.CLIENT_ADMIN o Role.CLIENT_USER como rol directo
        if (
          m.role !== Role.CLIENT_ADMIN &&
          m.role !== Role.CLIENT_USER
        ) {
          continue;
        }
      }

      const effectiveRole = parentMspMembership
        ? parentMspMembership.role
        : m.role;

      selectableMap.set(org.id, {
        id: org.id,
        name: org.name,
        slug: org.slug,
        type: OrganizationType.CLIENT,
        mspId: org.mspId,
        role: effectiveRole,
      });
    }

    return Array.from(selectableMap.values()).sort((a, b) => {
      const cmp = a.name.localeCompare(b.name);
      return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
    });
  }

  async resolveEffectiveContext(
    userId: string,
    targetOrgId: string,
    manager?: EntityManager,
  ): Promise<EffectiveTenantContext | null> {
    const userRepo = manager
      ? manager.getRepository(User)
      : this.userRepository;
    const orgRepo = manager
      ? manager.getRepository(Organization)
      : this.organizationRepository;
    const membershipRepo = manager
      ? manager.getRepository(Membership)
      : this.membershipRepository;

    const user = await userRepo.findOne({
      where: { id: userId },
      withDeleted: false,
    });

    if (!user || !user.isActive || user.deletedAt !== null) {
      return null;
    }

    if (user.platformRole === Role.PLATFORM_ADMIN) {
      return null;
    }

    const targetOrg = await orgRepo.findOne({
      where: { id: targetOrgId },
      relations: { msp: true },
      withDeleted: false,
    });

    if (
      !targetOrg ||
      targetOrg.deletedAt !== null ||
      targetOrg.status !== OrganizationStatus.ACTIVE
    ) {
      return null;
    }

    if (targetOrg.type === OrganizationType.MSP) {
      const directMembership = await membershipRepo.findOne({
        where: {
          userId,
          organizationId: targetOrgId,
          isActive: true,
        },
      });

      if (
        !directMembership ||
        (directMembership.role !== Role.MSP_ADMIN &&
          directMembership.role !== Role.MSP_TECHNICIAN)
      ) {
        return null;
      }

      return {
        orgId: targetOrg.id,
        mspId: targetOrg.id,
        role: directMembership.role,
      };
    }

    if (targetOrg.type === OrganizationType.CLIENT) {
      if (targetOrg.mspId === null) {
        return null;
      }

      const msp = targetOrg.msp;
      if (
        !msp ||
        msp.deletedAt !== null ||
        msp.status !== OrganizationStatus.ACTIVE ||
        msp.type !== OrganizationType.MSP ||
        msp.id !== targetOrg.mspId
      ) {
        return null;
      }

      const directMembership = await membershipRepo.findOne({
        where: {
          userId,
          organizationId: targetOrgId,
          isActive: true,
        },
      });

      const mspMembership = await membershipRepo.findOne({
        where: {
          userId,
          organizationId: targetOrg.mspId,
          isActive: true,
        },
      });

      // Precedencia: si existe membresía en la MSP dueña, prevalece su rol
      if (
        mspMembership &&
        (mspMembership.role === Role.MSP_ADMIN ||
          mspMembership.role === Role.MSP_TECHNICIAN)
      ) {
        return {
          orgId: targetOrg.id,
          mspId: targetOrg.mspId,
          role: mspMembership.role,
        };
      }

      // Si no hay membresía en la MSP, debe tener membresía directa CLIENT_*
      if (
        directMembership &&
        (directMembership.role === Role.CLIENT_ADMIN ||
          directMembership.role === Role.CLIENT_USER)
      ) {
        return {
          orgId: targetOrg.id,
          mspId: targetOrg.mspId,
          role: directMembership.role,
        };
      }

      return null;
    }

    return null;
  }
}
