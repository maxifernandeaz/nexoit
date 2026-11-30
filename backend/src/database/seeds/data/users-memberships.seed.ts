import { EntityManager } from 'typeorm';
import { Role } from '../../entities/enums.js';
import { Invitation } from '../../entities/invitation.entity.js';
import { Membership } from '../../entities/membership.entity.js';
import { User } from '../../entities/user.entity.js';
import {
  SEED_INVITE_TOKEN_EXPIRED,
  SEED_INVITE_TOKEN_PENDING,
  type SeedCounter,
  daysFromNow,
  getSeedDefaultPassword,
  hashInvitationToken,
  hashPassword,
} from '../seed-helpers.js';
import type {
  SeedOrganizationSlug,
  SeededOrganizations,
} from './organizations.seed.js';

export type SeedUserEmail =
  | 'platform.admin@nexoit.local'
  | 'msp.admin@alpha.local'
  | 'msp.tech@alpha.local'
  | 'client.admin@acme.local'
  | 'client.user@acme.local'
  | 'multi.org@nexoit.local'
  | 'msp.admin@beta.local';

export type SeededUsers = Record<SeedUserEmail, User>;

type UserSeedInput = {
  email: SeedUserEmail;
  fullName: string;
  platformRole: Role | null;
};

type MembershipSeedInput = {
  userEmail: SeedUserEmail;
  organizationSlug: SeedOrganizationSlug;
  role: Role;
};

type InvitationSeedInput = {
  email: string;
  organizationSlug: SeedOrganizationSlug;
  role: Role;
  rawToken: string;
  expiresOffsetDays: number;
  invitedByEmail: SeedUserEmail;
};

const USER_DEFINITIONS: readonly UserSeedInput[] = [
  {
    email: 'platform.admin@nexoit.local',
    fullName: 'Lucía Fernández',
    platformRole: Role.PLATFORM_ADMIN,
  },
  {
    email: 'msp.admin@alpha.local',
    fullName: 'Martín Gómez',
    platformRole: null,
  },
  {
    email: 'msp.tech@alpha.local',
    fullName: 'Sofía Pereyra',
    platformRole: null,
  },
  {
    email: 'client.admin@acme.local',
    fullName: 'Carlos Méndez',
    platformRole: null,
  },
  {
    email: 'client.user@acme.local',
    fullName: 'Valentina Ríos',
    platformRole: null,
  },
  {
    email: 'multi.org@nexoit.local',
    fullName: 'Diego Morales',
    platformRole: null,
  },
  {
    email: 'msp.admin@beta.local',
    fullName: 'Laura Vega',
    platformRole: null,
  },
];

const MEMBERSHIP_DEFINITIONS: readonly MembershipSeedInput[] = [
  {
    userEmail: 'msp.admin@alpha.local',
    organizationSlug: 'nexoit-msp-alpha',
    role: Role.MSP_ADMIN,
  },
  {
    userEmail: 'msp.tech@alpha.local',
    organizationSlug: 'nexoit-msp-alpha',
    role: Role.MSP_TECHNICIAN,
  },
  {
    userEmail: 'client.admin@acme.local',
    organizationSlug: 'client-acme-ar',
    role: Role.CLIENT_ADMIN,
  },
  {
    userEmail: 'client.user@acme.local',
    organizationSlug: 'client-acme-ar',
    role: Role.CLIENT_USER,
  },
  {
    userEmail: 'multi.org@nexoit.local',
    organizationSlug: 'nexoit-msp-alpha',
    role: Role.MSP_TECHNICIAN,
  },
  {
    userEmail: 'multi.org@nexoit.local',
    organizationSlug: 'client-clinica-sur',
    role: Role.CLIENT_ADMIN,
  },
  {
    userEmail: 'msp.admin@beta.local',
    organizationSlug: 'nexoit-msp-beta',
    role: Role.MSP_ADMIN,
  },
];

const INVITATION_DEFINITIONS: readonly InvitationSeedInput[] = [
  {
    email: 'nuevo.tecnico@alpha.local',
    organizationSlug: 'nexoit-msp-alpha',
    role: Role.MSP_TECHNICIAN,
    rawToken: SEED_INVITE_TOKEN_PENDING,
    expiresOffsetDays: 7,
    invitedByEmail: 'msp.admin@alpha.local',
  },
  {
    email: 'invitacion.vencida@acme.local',
    organizationSlug: 'client-acme-ar',
    role: Role.CLIENT_USER,
    rawToken: SEED_INVITE_TOKEN_EXPIRED,
    expiresOffsetDays: -3,
    invitedByEmail: 'msp.admin@alpha.local',
  },
];

export async function seedUsersMembershipsAndInvitations(
  manager: EntityManager,
  organizations: SeededOrganizations,
): Promise<{
  users: SeededUsers;
  counters: SeedCounter[];
}> {
  const userRepo = manager.getRepository(User);
  const membershipRepo = manager.getRepository(Membership);
  const invitationRepo = manager.getRepository(Invitation);

  const usersCounter: SeedCounter = { entity: 'User', created: 0, skipped: 0 };
  const membershipsCounter: SeedCounter = {
    entity: 'Membership',
    created: 0,
    skipped: 0,
  };
  const invitationsCounter: SeedCounter = {
    entity: 'Invitation',
    created: 0,
    skipped: 0,
  };

  let cachedPasswordHash: string | null = null;
  const users = {} as SeededUsers;

  for (const def of USER_DEFINITIONS) {
    const normalizedEmail = def.email.trim().toLowerCase();
    const existing = await userRepo.findOne({
      where: { email: normalizedEmail },
      withDeleted: true,
    });

    if (existing) {
      users[def.email] = existing;
      usersCounter.skipped += 1;
      continue;
    }

    if (cachedPasswordHash === null) {
      cachedPasswordHash = await hashPassword(getSeedDefaultPassword());
    }

    const entity = userRepo.create({
      email: normalizedEmail,
      passwordHash: cachedPasswordHash,
      fullName: def.fullName,
      platformRole: def.platformRole,
      isActive: true,
      sessionVersion: 0,
    });

    users[def.email] = await userRepo.save(entity);
    usersCounter.created += 1;
  }

  for (const def of MEMBERSHIP_DEFINITIONS) {
    const userId = users[def.userEmail].id;
    const organizationId = organizations[def.organizationSlug].id;

    const existing = await membershipRepo.findOne({
      where: { userId, organizationId },
    });

    if (existing) {
      membershipsCounter.skipped += 1;
      continue;
    }

    const entity = membershipRepo.create({
      userId,
      organizationId,
      role: def.role,
      isActive: true,
    });

    await membershipRepo.save(entity);
    membershipsCounter.created += 1;
  }

  for (const def of INVITATION_DEFINITIONS) {
    const tokenHash = hashInvitationToken(def.rawToken);
    const existing = await invitationRepo.findOne({
      where: { tokenHash },
    });

    if (existing) {
      invitationsCounter.skipped += 1;
      continue;
    }

    const entity = invitationRepo.create({
      email: def.email.trim().toLowerCase(),
      organizationId: organizations[def.organizationSlug].id,
      role: def.role,
      tokenHash,
      invitedById: users[def.invitedByEmail].id,
      expiresAt: daysFromNow(def.expiresOffsetDays),
      acceptedAt: null,
      revokedAt: null,
    });

    await invitationRepo.save(entity);
    invitationsCounter.created += 1;
  }

  return {
    users,
    counters: [usersCounter, membershipsCounter, invitationsCounter],
  };
}
