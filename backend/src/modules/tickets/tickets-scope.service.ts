import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { Ticket } from '../../database/entities/ticket.entity.js';
import { AuditService } from '../audit/audit.service.js';
import {
  ACCESS_DENIED_MESSAGE,
  ORGANIZATION_ID_REQUIRED_FOR_MSP_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  ORGANIZATION_SUSPENDED_MESSAGE,
  TICKET_NOT_FOUND_MESSAGE,
} from './tickets.constants.js';

export type TicketRequestContext = {
  ipAddress?: string | null;
  userAgent?: string | null;
  method?: string;
};

/**
 * Resultado de la resolución de ámbito organizacional para creación de tickets.
 */
export type ResolvedTicketScope = {
  actorRole: Role;
  targetOrg: Organization;
};

/**
 * Resultado de la resolución de ámbito para listado de tickets.
 */
export type ResolvedTicketListScope = {
  actorRole: Role;
  clientOrgIds: string[];
  targetOrg?: Organization;
};

@Injectable()
export class TicketsScopeService {
  private readonly logger = new Logger(TicketsScopeService.name);

  constructor(
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    @InjectRepository(Ticket)
    private readonly ticketRepository: Repository<Ticket>,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Resuelve el ámbito organizacional para creación de tickets (POST /api/tickets).
   * - PLATFORM_ADMIN → 403
   * - Sesión MSP: organizationId obligatorio, valida CLIENT de su MSP.
   * - Sesión CLIENT: organizationId opcional, debe coincidir con auth.orgId.
   */
  async resolveForMutation(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { requireActive: boolean; manager?: EntityManager },
    context?: TicketRequestContext,
  ): Promise<ResolvedTicketScope> {
    this.assertAuthenticatedTenantContext(auth);

    const isMspSession = auth.orgId === auth.mspId;

    if (isMspSession) {
      return this.resolveForMspMutation(
        auth,
        requestedOrgId,
        options,
        context,
      );
    }

    return this.resolveForClientSession(
      auth,
      requestedOrgId,
      options,
      context,
    );
  }

  /**
   * Resuelve el ámbito organizacional para listado de tickets (GET /api/tickets).
   * - PLATFORM_ADMIN → 403
   * - Sesión MSP sin organizationId: agrega todas las CLIENT del MSP (incluidas SUSPENDED).
   * - Sesión MSP con organizationId: filtra a esa CLIENT validada.
   * - Sesión CLIENT: solo auth.orgId.
   */
  async resolveForList(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { manager?: EntityManager },
    context?: TicketRequestContext,
  ): Promise<ResolvedTicketListScope> {
    this.assertAuthenticatedTenantContext(auth);

    const isMspSession = auth.orgId === auth.mspId;

    if (isMspSession) {
      return this.resolveForMspList(auth, requestedOrgId, options, context);
    }

    return this.resolveForClientList(auth, requestedOrgId, context);
  }

  /**
   * Resuelve acceso a un ticket por ID validando existencia, ámbito multi-tenant,
   * estado activo de la organización CLIENT (si aplica) y propiedad de CLIENT_USER.
   */
  async resolveTicketAccess(
    auth: AuthContext,
    ticketId: string,
    options: { requireActiveOrg: boolean; manager?: EntityManager },
    context?: TicketRequestContext,
  ): Promise<Ticket> {
    this.assertAuthenticatedTenantContext(auth);

    const repo = options.manager
      ? options.manager.getRepository(Ticket)
      : this.ticketRepository;

    const ticket = await repo.findOne({
      where: { id: ticketId },
      withDeleted: true,
      relations: ['organization'],
    });

    if (!ticket || ticket.deletedAt !== null) {
      throw new NotFoundException(TICKET_NOT_FOUND_MESSAGE);
    }

    await this.assertTicketScope(auth, ticket, options, context);
    return ticket;
  }

  /**
   * Valida ámbito, estado de la organización CLIENT y propiedad de CLIENT_USER
   * sobre una instancia ya cargada de Ticket.
   */
  async assertTicketScope(
    auth: AuthContext,
    ticket: Ticket,
    options: { requireActiveOrg: boolean; manager?: EntityManager },
    context?: TicketRequestContext,
  ): Promise<void> {
    this.assertAuthenticatedTenantContext(auth);

    const isMspSession = auth.orgId === auth.mspId;
    const org =
      ticket.organization ??
      (await this.findOrganization(ticket.organizationId, options.manager, true));

    if (isMspSession) {
      if (
        ticket.mspId !== auth.mspId ||
        !org ||
        org.deletedAt !== null ||
        org.type !== OrganizationType.CLIENT ||
        org.mspId !== auth.mspId
      ) {
        await this.recordCrossTenantDenied(auth, 'Ticket', ticket.id, context);
        throw new NotFoundException(TICKET_NOT_FOUND_MESSAGE);
      }

      if (
        options.requireActiveOrg &&
        org.status !== OrganizationStatus.ACTIVE
      ) {
        throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
      }
      return;
    }

    if (ticket.organizationId !== auth.orgId) {
      await this.recordCrossTenantDenied(auth, 'Ticket', ticket.id, context);
      throw new NotFoundException(TICKET_NOT_FOUND_MESSAGE);
    }

    if (options.requireActiveOrg) {
      if (!org || org.deletedAt !== null || org.type !== OrganizationType.CLIENT) {
        throw new NotFoundException(TICKET_NOT_FOUND_MESSAGE);
      }
      if (org.status !== OrganizationStatus.ACTIVE) {
        throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
      }
    }

    if (
      auth.role === Role.CLIENT_USER &&
      ticket.requesterId !== auth.userId
    ) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }
  }

  /**
   * Valida si CLIENT_USER puede filtrar por el requesterId indicado en GET /api/tickets.
   */
  assertListRequesterFilter(
    auth: AuthContext,
    requestedRequesterId: string | undefined,
  ): void {
    if (
      auth.role === Role.CLIENT_USER &&
      requestedRequesterId !== undefined &&
      requestedRequesterId !== auth.userId
    ) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }
  }

  /**
   * Registra un intento de acceso cross-tenant fuera de transacción.
   */
  async recordCrossTenantDenied(
    auth: AuthContext,
    entityType: 'Organization' | 'Ticket',
    entityId: string,
    context?: TicketRequestContext,
  ): Promise<void> {
    try {
      await this.auditService.record({
        action: 'auth.cross_tenant_denied',
        entityType,
        entityId,
        actorUserId: auth.userId,
        organizationId: auth.orgId ?? null,
        metadata: {
          ...(entityType === 'Organization'
            ? { attemptedOrganizationId: entityId }
            : { attemptedTicketId: entityId }),
          method: context?.method?.toUpperCase() ?? 'UNKNOWN',
        },
        ipAddress: context?.ipAddress ?? null,
        userAgent: context?.userAgent ?? null,
      });
    } catch (auditError) {
      this.logger.error(
        `Error registrando auditoría cross-tenant para ${entityType} ${entityId}`,
        auditError,
      );
    }
  }

  // ─── Helpers privados ────────────────────────────────────────────────

  private assertAuthenticatedTenantContext(auth: AuthContext): void {
    if (auth.platformRole === Role.PLATFORM_ADMIN) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }

    if (!auth.orgId || !auth.role || !auth.mspId) {
      throw new ForbiddenException(ACCESS_DENIED_MESSAGE);
    }
  }

  private async resolveForMspMutation(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { requireActive: boolean; manager?: EntityManager },
    context?: TicketRequestContext,
  ): Promise<ResolvedTicketScope> {
    if (!requestedOrgId) {
      throw new BadRequestException(ORGANIZATION_ID_REQUIRED_FOR_MSP_MESSAGE);
    }

    const org = await this.findOrganization(requestedOrgId, options.manager);

    if (
      !org ||
      org.type !== OrganizationType.CLIENT ||
      org.mspId !== auth.mspId
    ) {
      if (
        org &&
        (org.type !== OrganizationType.CLIENT || org.mspId !== auth.mspId)
      ) {
        await this.recordCrossTenantDenied(
          auth,
          'Organization',
          requestedOrgId,
          context,
        );
      }
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    if (options.requireActive && org.status !== OrganizationStatus.ACTIVE) {
      throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
    }

    return {
      actorRole: auth.role!,
      targetOrg: org,
    };
  }

  private async resolveForMspList(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { manager?: EntityManager },
    context?: TicketRequestContext,
  ): Promise<ResolvedTicketListScope> {
    if (!requestedOrgId) {
      const repo = options.manager
        ? options.manager.getRepository(Organization)
        : this.organizationRepository;

      const clientOrgs = await repo.find({
        where: {
          mspId: auth.mspId!,
          type: OrganizationType.CLIENT,
        },
        withDeleted: false,
        select: { id: true },
      });

      return {
        actorRole: auth.role!,
        clientOrgIds: clientOrgs.map((org) => org.id),
      };
    }

    const org = await this.findOrganization(requestedOrgId, options.manager);

    if (
      !org ||
      org.type !== OrganizationType.CLIENT ||
      org.mspId !== auth.mspId
    ) {
      if (
        org &&
        (org.type !== OrganizationType.CLIENT || org.mspId !== auth.mspId)
      ) {
        await this.recordCrossTenantDenied(
          auth,
          'Organization',
          requestedOrgId,
          context,
        );
      }
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    return {
      actorRole: auth.role!,
      clientOrgIds: [org.id],
      targetOrg: org,
    };
  }

  private async resolveForClientSession(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    options: { requireActive: boolean; manager?: EntityManager },
    context?: TicketRequestContext,
  ): Promise<ResolvedTicketScope> {
    if (requestedOrgId && requestedOrgId !== auth.orgId) {
      await this.recordCrossTenantDenied(
        auth,
        'Organization',
        requestedOrgId,
        context,
      );
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    const org = await this.findOrganization(auth.orgId!, options.manager);

    if (!org || org.type !== OrganizationType.CLIENT) {
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    if (options.requireActive && org.status !== OrganizationStatus.ACTIVE) {
      throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
    }

    return {
      actorRole: auth.role!,
      targetOrg: org,
    };
  }

  private async resolveForClientList(
    auth: AuthContext,
    requestedOrgId: string | undefined,
    context?: TicketRequestContext,
  ): Promise<ResolvedTicketListScope> {
    if (requestedOrgId && requestedOrgId !== auth.orgId) {
      await this.recordCrossTenantDenied(
        auth,
        'Organization',
        requestedOrgId,
        context,
      );
      throw new NotFoundException(ORGANIZATION_NOT_FOUND_MESSAGE);
    }

    return {
      actorRole: auth.role!,
      clientOrgIds: [auth.orgId!],
    };
  }

  private async findOrganization(
    id: string,
    manager?: EntityManager,
    withDeleted = false,
  ): Promise<Organization | null> {
    const repo = manager
      ? manager.getRepository(Organization)
      : this.organizationRepository;

    return repo.findOne({
      where: { id },
      withDeleted,
    });
  }
}
