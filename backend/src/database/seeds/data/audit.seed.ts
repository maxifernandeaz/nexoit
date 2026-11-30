import { EntityManager } from 'typeorm';
import { AuditLog } from '../../entities/audit-log.entity.js';
import {
  SEED_UUIDS,
  type SeedCounter,
  daysFromNow,
} from '../seed-helpers.js';
import type { SeededAssets } from './assets.seed.js';
import type { SeededMaintenanceTasks } from './maintenance.seed.js';
import type {
  SeedOrganizationSlug,
  SeededOrganizations,
} from './organizations.seed.js';
import type { SeededTickets } from './tickets.seed.js';
import type { SeedUserEmail, SeededUsers } from './users-memberships.seed.js';

type AuditLogSeedInput = {
  id: string;
  organizationSlug: SeedOrganizationSlug;
  actorEmail: SeedUserEmail;
  action: string;
  entityType:
    | 'User'
    | 'Organization'
    | 'Invitation'
    | 'Asset'
    | 'Ticket'
    | 'MaintenanceTask';
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string;
  userAgent: string;
  offsetDays: number;
};

const USER_AGENT_CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const USER_AGENT_FIREFOX =
  'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0';

export async function seedAuditLogs(
  manager: EntityManager,
  organizations: SeededOrganizations,
  users: SeededUsers,
  assets: SeededAssets,
  tickets: SeededTickets,
  tasks: SeededMaintenanceTasks,
): Promise<{ counter: SeedCounter }> {
  const auditRepo = manager.getRepository(AuditLog);
  const counter: SeedCounter = {
    entity: 'AuditLog',
    created: 0,
    skipped: 0,
  };

  const definitions: readonly AuditLogSeedInput[] = [
    {
      id: SEED_UUIDS.auditLogs.orgAlphaCreated,
      organizationSlug: 'nexoit-msp-alpha',
      actorEmail: 'platform.admin@nexoit.local',
      action: 'organization.created',
      entityType: 'Organization',
      entityId: organizations['nexoit-msp-alpha'].id,
      metadata: { slug: 'nexoit-msp-alpha', type: 'MSP' },
      ipAddress: '190.12.45.10',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -29,
    },
    {
      id: SEED_UUIDS.auditLogs.orgAcmeCreated,
      organizationSlug: 'client-acme-ar',
      actorEmail: 'msp.admin@alpha.local',
      action: 'organization.created',
      entityType: 'Organization',
      entityId: organizations['client-acme-ar'].id,
      metadata: { slug: 'client-acme-ar', type: 'CLIENT' },
      ipAddress: '190.12.45.11',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -28,
    },
    {
      id: SEED_UUIDS.auditLogs.orgClinicaCreated,
      organizationSlug: 'client-clinica-sur',
      actorEmail: 'msp.admin@alpha.local',
      action: 'organization.created',
      entityType: 'Organization',
      entityId: organizations['client-clinica-sur'].id,
      metadata: { slug: 'client-clinica-sur', type: 'CLIENT' },
      ipAddress: '190.12.45.11',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -27,
    },
    {
      id: SEED_UUIDS.auditLogs.orgTextilCreated,
      organizationSlug: 'client-textil-norte',
      actorEmail: 'msp.admin@alpha.local',
      action: 'organization.created',
      entityType: 'Organization',
      entityId: organizations['client-textil-norte'].id,
      metadata: { slug: 'client-textil-norte', type: 'CLIENT' },
      ipAddress: '190.12.45.11',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -26,
    },
    {
      id: SEED_UUIDS.auditLogs.orgBetaCreated,
      organizationSlug: 'nexoit-msp-beta',
      actorEmail: 'platform.admin@nexoit.local',
      action: 'organization.created',
      entityType: 'Organization',
      entityId: organizations['nexoit-msp-beta'].id,
      metadata: { slug: 'nexoit-msp-beta', type: 'MSP' },
      ipAddress: '181.44.88.20',
      userAgent: USER_AGENT_FIREFOX,
      offsetDays: -25,
    },
    {
      id: SEED_UUIDS.auditLogs.orgBetaUnoCreated,
      organizationSlug: 'client-beta-uno',
      actorEmail: 'msp.admin@beta.local',
      action: 'organization.created',
      entityType: 'Organization',
      entityId: organizations['client-beta-uno'].id,
      metadata: { slug: 'client-beta-uno', type: 'CLIENT' },
      ipAddress: '181.44.88.21',
      userAgent: USER_AGENT_FIREFOX,
      offsetDays: -24,
    },
    {
      id: SEED_UUIDS.auditLogs.orgTextilSuspended,
      organizationSlug: 'client-textil-norte',
      actorEmail: 'msp.admin@alpha.local',
      action: 'organization.suspended',
      entityType: 'Organization',
      entityId: organizations['client-textil-norte'].id,
      metadata: { reason: 'contract_paused', slug: 'client-textil-norte' },
      ipAddress: '190.12.45.11',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -21,
    },
    {
      id: SEED_UUIDS.auditLogs.assetServerCreated,
      organizationSlug: 'client-acme-ar',
      actorEmail: 'msp.tech@alpha.local',
      action: 'asset.created',
      entityType: 'Asset',
      entityId: assets['ACME-SRV-001'].id,
      metadata: { assetTag: 'ACME-SRV-001', category: 'SERVER' },
      ipAddress: '190.12.45.18',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -20,
    },
    {
      id: SEED_UUIDS.auditLogs.assetFirewallCreated,
      organizationSlug: 'client-acme-ar',
      actorEmail: 'msp.tech@alpha.local',
      action: 'asset.created',
      entityType: 'Asset',
      entityId: assets['ACME-NET-002'].id,
      metadata: { assetTag: 'ACME-NET-002', category: 'NETWORK' },
      ipAddress: '190.12.45.18',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -19,
    },
    {
      id: SEED_UUIDS.auditLogs.assetClinicaSrvCreated,
      organizationSlug: 'client-clinica-sur',
      actorEmail: 'msp.tech@alpha.local',
      action: 'asset.created',
      entityType: 'Asset',
      entityId: assets['CSUR-SRV-001'].id,
      metadata: { assetTag: 'CSUR-SRV-001', category: 'SERVER' },
      ipAddress: '190.12.45.18',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -18,
    },
    {
      id: SEED_UUIDS.auditLogs.assetBetaLapCreated,
      organizationSlug: 'client-beta-uno',
      actorEmail: 'msp.admin@beta.local',
      action: 'asset.created',
      entityType: 'Asset',
      entityId: assets['BETA-LAP-001'].id,
      metadata: { assetTag: 'BETA-LAP-001', category: 'LAPTOP' },
      ipAddress: '181.44.88.21',
      userAgent: USER_AGENT_FIREFOX,
      offsetDays: -17,
    },
    {
      id: SEED_UUIDS.auditLogs.maintenanceAcmeCompleted,
      organizationSlug: 'client-acme-ar',
      actorEmail: 'msp.tech@alpha.local',
      action: 'maintenance.completed',
      entityType: 'MaintenanceTask',
      entityId: tasks['alpha-5'].id,
      metadata: { code: 'MNT-0005', status: 'COMPLETED' },
      ipAddress: '190.12.45.18',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -14,
    },
    {
      id: SEED_UUIDS.auditLogs.authLoginAlphaAdmin,
      organizationSlug: 'nexoit-msp-alpha',
      actorEmail: 'msp.admin@alpha.local',
      action: 'auth.login_succeeded',
      entityType: 'User',
      entityId: users['msp.admin@alpha.local'].id,
      metadata: {
        email: 'msp.admin@alpha.local',
        platform: false,
      },
      ipAddress: '190.12.45.11',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -12,
    },
    {
      id: SEED_UUIDS.auditLogs.authLoginAcmeAdmin,
      organizationSlug: 'client-acme-ar',
      actorEmail: 'client.admin@acme.local',
      action: 'auth.login_succeeded',
      entityType: 'User',
      entityId: users['client.admin@acme.local'].id,
      metadata: {
        email: 'client.admin@acme.local',
        platform: false,
      },
      ipAddress: '200.55.14.90',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -11,
    },
    {
      id: SEED_UUIDS.auditLogs.authLoginBetaAdmin,
      organizationSlug: 'nexoit-msp-beta',
      actorEmail: 'msp.admin@beta.local',
      action: 'auth.login_succeeded',
      entityType: 'User',
      entityId: users['msp.admin@beta.local'].id,
      metadata: {
        email: 'msp.admin@beta.local',
        platform: false,
      },
      ipAddress: '181.44.88.21',
      userAgent: USER_AGENT_FIREFOX,
      offsetDays: -10,
    },
    {
      id: SEED_UUIDS.auditLogs.maintenanceClinicaCompleted,
      organizationSlug: 'client-clinica-sur',
      actorEmail: 'msp.tech@alpha.local',
      action: 'maintenance.completed',
      entityType: 'MaintenanceTask',
      entityId: tasks['alpha-9'].id,
      metadata: { code: 'MNT-0009', status: 'COMPLETED' },
      ipAddress: '190.12.45.18',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -7,
    },
    {
      id: SEED_UUIDS.auditLogs.invitationAcmeExpired,
      organizationSlug: 'client-acme-ar',
      actorEmail: 'msp.admin@alpha.local',
      action: 'invitation.created',
      entityType: 'Invitation',
      entityId: null,
      metadata: {
        email: 'invitacion.vencida@acme.local',
        role: 'CLIENT_USER',
      },
      ipAddress: '190.12.45.11',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -6,
    },
    {
      id: SEED_UUIDS.auditLogs.ticketCreated,
      organizationSlug: 'client-acme-ar',
      actorEmail: 'client.admin@acme.local',
      action: 'ticket.created',
      entityType: 'Ticket',
      entityId: tickets['alpha-1'].id,
      metadata: { code: 'TKT-0001', priority: 'HIGH', category: 'SOFTWARE' },
      ipAddress: '200.55.14.90',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -5,
    },
    {
      id: SEED_UUIDS.auditLogs.ticketPublicComment,
      organizationSlug: 'client-acme-ar',
      actorEmail: 'client.user@acme.local',
      action: 'ticket.comment_added',
      entityType: 'Ticket',
      entityId: tickets['alpha-1'].id,
      metadata: {
        ticketCode: 'TKT-0001',
        commentId: SEED_UUIDS.ticketComments.tkt1PublicClient,
        isInternal: false,
      },
      ipAddress: '200.55.14.92',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -4,
    },
    {
      id: SEED_UUIDS.auditLogs.ticketInternalComment,
      organizationSlug: 'client-acme-ar',
      actorEmail: 'msp.tech@alpha.local',
      action: 'ticket.comment_added',
      entityType: 'Ticket',
      entityId: tickets['alpha-1'].id,
      metadata: {
        ticketCode: 'TKT-0001',
        commentId: SEED_UUIDS.ticketComments.tkt1InternalTech,
        isInternal: true,
      },
      ipAddress: '190.12.45.18',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -3,
    },
    {
      id: SEED_UUIDS.auditLogs.ticketAcme2InternalComment,
      organizationSlug: 'client-acme-ar',
      actorEmail: 'msp.tech@alpha.local',
      action: 'ticket.comment_added',
      entityType: 'Ticket',
      entityId: tickets['alpha-2'].id,
      metadata: {
        ticketCode: 'TKT-0001',
        commentId: SEED_UUIDS.ticketComments.tkt2InternalTech,
        isInternal: true,
      },
      ipAddress: '190.12.45.18',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -3,
    },
    {
      id: SEED_UUIDS.auditLogs.ticketAcme2Created,
      organizationSlug: 'client-acme-ar',
      actorEmail: 'client.admin@acme.local',
      action: 'ticket.created',
      entityType: 'Ticket',
      entityId: tickets['alpha-2'].id,
      metadata: { code: 'TKT-0002', priority: 'URGENT', category: 'NETWORK' },
      ipAddress: '200.55.14.90',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -2,
    },
    {
      id: SEED_UUIDS.auditLogs.ticketAcme1StatusChanged,
      organizationSlug: 'client-acme-ar',
      actorEmail: 'msp.tech@alpha.local',
      action: 'ticket.status_changed',
      entityType: 'Ticket',
      entityId: tickets['alpha-1'].id,
      metadata: {
        code: 'TKT-0001',
        previousStatus: 'IN_PROGRESS',
        newStatus: 'RESOLVED',
      },
      ipAddress: '190.12.45.18',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -1,
    },
    {
      id: SEED_UUIDS.auditLogs.maintenanceCreated,
      organizationSlug: 'client-acme-ar',
      actorEmail: 'msp.admin@alpha.local',
      action: 'maintenance.completed',
      entityType: 'MaintenanceTask',
      entityId: tasks['alpha-4'].id,
      metadata: { code: 'MNT-0004', status: 'SCHEDULED' },
      ipAddress: '190.12.45.11',
      userAgent: USER_AGENT_CHROME,
      offsetDays: -1,
    },
    {
      id: SEED_UUIDS.auditLogs.invitationCreated,
      organizationSlug: 'nexoit-msp-alpha',
      actorEmail: 'msp.admin@alpha.local',
      action: 'invitation.created',
      entityType: 'Invitation',
      entityId: null,
      metadata: {
        email: 'nuevo.tecnico@alpha.local',
        role: 'MSP_TECHNICIAN',
      },
      ipAddress: '190.12.45.11',
      userAgent: USER_AGENT_CHROME,
      offsetDays: 0,
    },
  ];

  for (const def of definitions) {
    const existing = await auditRepo.findOne({
      where: { id: def.id },
    });

    if (existing) {
      counter.skipped += 1;
      continue;
    }

    const entity = auditRepo.create({
      id: def.id,
      organizationId: organizations[def.organizationSlug].id,
      actorUserId: users[def.actorEmail].id,
      action: def.action,
      entityType: def.entityType,
      entityId: def.entityId,
      metadata: def.metadata,
      ipAddress: def.ipAddress,
      userAgent: def.userAgent,
      createdAt: daysFromNow(def.offsetDays),
    });

    await auditRepo.save(entity);
    counter.created += 1;
  }

  return { counter };
}
