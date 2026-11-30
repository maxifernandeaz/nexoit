import { EntityManager } from 'typeorm';
import {
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../../entities/enums.js';
import { TicketComment } from '../../entities/ticket-comment.entity.js';
import { Ticket } from '../../entities/ticket.entity.js';
import {
  SEED_UUIDS,
  type SeedCounter,
  daysFromNow,
} from '../seed-helpers.js';
import type { SeedAssetTag, SeededAssets } from './assets.seed.js';
import type {
  SeedOrganizationSlug,
  SeededOrganizations,
} from './organizations.seed.js';
import type { SeedUserEmail, SeededUsers } from './users-memberships.seed.js';

export type SeedTicketKey =
  | 'alpha-1'
  | 'alpha-2'
  | 'alpha-3'
  | 'alpha-4'
  | 'alpha-5'
  | 'alpha-6'
  | 'alpha-7'
  | 'alpha-8'
  | 'alpha-9'
  | 'alpha-10'
  | 'alpha-11'
  | 'alpha-12'
  | 'beta-1'
  | 'beta-2';

export type SeededTickets = Record<SeedTicketKey, Ticket>;

type TicketSeedInput = {
  key: SeedTicketKey;
  mspSlug: 'nexoit-msp-alpha' | 'nexoit-msp-beta';
  organizationSlug: SeedOrganizationSlug;
  ticketNumber: number;
  title: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  category: TicketCategory;
  createdByEmail: SeedUserEmail;
  requesterEmail: SeedUserEmail | null;
  assignedToEmail: SeedUserEmail | null;
  assetTag: SeedAssetTag | null;
  resolvedOffsetDays: number | null;
  closedOffsetDays: number | null;
};

type TicketCommentSeedInput = {
  id: string;
  ticketKey: SeedTicketKey;
  authorEmail: SeedUserEmail;
  body: string;
  isInternal: boolean;
};

const TICKET_DEFINITIONS: readonly TicketSeedInput[] = [
  // client-acme-ar (9 tickets en MSP Alpha: 1..9)
  {
    key: 'alpha-1',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    ticketNumber: 1,
    title: 'Lentitud intermitente en ERP al emitir remitos',
    description:
      'Los usuarios de logística reportan demoras de hasta 15 segundos al confirmar remitos en horas pico.',
    status: TicketStatus.RESOLVED,
    priority: TicketPriority.HIGH,
    category: TicketCategory.SOFTWARE,
    createdByEmail: 'client.admin@acme.local',
    requesterEmail: 'client.user@acme.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'ACME-SRV-001',
    resolvedOffsetDays: -1,
    closedOffsetDays: null,
  },
  {
    key: 'alpha-2',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    ticketNumber: 2,
    title: 'Corte intermitente de VPN con depósito norte',
    description:
      'El túnel IPSec se reinicia cada 2 horas provocando pérdida de conexión con las terminales.',
    status: TicketStatus.IN_PROGRESS,
    priority: TicketPriority.URGENT,
    category: TicketCategory.NETWORK,
    createdByEmail: 'client.admin@acme.local',
    requesterEmail: 'client.admin@acme.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'ACME-NET-002',
    resolvedOffsetDays: null,
    closedOffsetDays: null,
  },
  {
    key: 'alpha-3',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    ticketNumber: 3,
    title: 'Recalentamiento y apagado repentino de notebook',
    description:
      'El equipo se apaga al ejecutar planillas pesadas; el cooler hace ruido constante.',
    status: TicketStatus.WAITING_CLIENT,
    priority: TicketPriority.MEDIUM,
    category: TicketCategory.HARDWARE,
    createdByEmail: 'client.user@acme.local',
    requesterEmail: 'client.user@acme.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'ACME-LAP-004',
    resolvedOffsetDays: null,
    closedOffsetDays: null,
  },
  {
    key: 'alpha-4',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    ticketNumber: 4,
    title: 'Alta de acceso SSO para nuevo analista de compras',
    description:
      'Solicitamos habilitar cuenta corporativa y permisos de lectura en el módulo de compras.',
    status: TicketStatus.OPEN,
    priority: TicketPriority.MEDIUM,
    category: TicketCategory.ACCESS,
    createdByEmail: 'client.admin@acme.local',
    requesterEmail: 'client.admin@acme.local',
    assignedToEmail: null,
    assetTag: null,
    resolvedOffsetDays: null,
    closedOffsetDays: null,
  },
  {
    key: 'alpha-5',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    ticketNumber: 5,
    title: 'Atasco recurrente en bandeja 2 de impresora multifunción',
    description:
      'Al imprimir formularios A4 dobles se traba la hoja en el rodillo de alimentación.',
    status: TicketStatus.CLOSED,
    priority: TicketPriority.LOW,
    category: TicketCategory.HARDWARE,
    createdByEmail: 'client.user@acme.local',
    requesterEmail: 'client.user@acme.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'ACME-PRT-006',
    resolvedOffsetDays: -6,
    closedOffsetDays: -5,
  },
  {
    key: 'alpha-6',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    ticketNumber: 6,
    title: 'Error de certificado en colector móvil Zebra TC26',
    description:
      'La app de picking muestra advertencia TLS al sincronizar contra el servidor interno.',
    status: TicketStatus.IN_PROGRESS,
    priority: TicketPriority.HIGH,
    category: TicketCategory.ACCESS,
    createdByEmail: 'client.user@acme.local',
    requesterEmail: 'client.user@acme.local',
    assignedToEmail: 'multi.org@nexoit.local',
    assetTag: 'ACME-MOB-008',
    resolvedOffsetDays: null,
    closedOffsetDays: null,
  },
  {
    key: 'alpha-7',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    ticketNumber: 7,
    title: 'Revisión de políticas de respaldo en nube',
    description:
      'Consulta sobre retención mensual de snapshots y tiempos estimados de restauración.',
    status: TicketStatus.OPEN,
    priority: TicketPriority.LOW,
    category: TicketCategory.OTHER,
    createdByEmail: 'client.admin@acme.local',
    requesterEmail: 'client.admin@acme.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: null,
    resolvedOffsetDays: null,
    closedOffsetDays: null,
  },
  {
    key: 'alpha-8',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    ticketNumber: 8,
    title: 'Actualización de agente antivirus en workstation depósito',
    description:
      'El puesto 3 no reporta telemetría desde hace 48 horas en la consola central.',
    status: TicketStatus.RESOLVED,
    priority: TicketPriority.MEDIUM,
    category: TicketCategory.SOFTWARE,
    createdByEmail: 'msp.tech@alpha.local',
    requesterEmail: 'client.user@acme.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'ACME-WKS-005',
    resolvedOffsetDays: -2,
    closedOffsetDays: null,
  },
  {
    key: 'alpha-9',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    ticketNumber: 9,
    title: 'Configuración de perfil de correo en notebook gerencia',
    description:
      'Migración de buzón archivado al nuevo equipo ThinkPad T14.',
    status: TicketStatus.CLOSED,
    priority: TicketPriority.LOW,
    category: TicketCategory.SOFTWARE,
    createdByEmail: 'client.admin@acme.local',
    requesterEmail: 'client.admin@acme.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'ACME-LAP-003',
    resolvedOffsetDays: -10,
    closedOffsetDays: -9,
  },

  // client-clinica-sur (3 tickets en MSP Alpha: 10..12)
  {
    key: 'alpha-10',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-clinica-sur',
    ticketNumber: 10,
    title: 'Alerta de temperatura en switch core piso 2',
    description:
      'El monitoreo SNMP disparó alerta amarilla por ventilador auxiliar degradado.',
    status: TicketStatus.IN_PROGRESS,
    priority: TicketPriority.URGENT,
    category: TicketCategory.NETWORK,
    createdByEmail: 'multi.org@nexoit.local',
    requesterEmail: 'multi.org@nexoit.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'CSUR-NET-003',
    resolvedOffsetDays: null,
    closedOffsetDays: null,
  },
  {
    key: 'alpha-11',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-clinica-sur',
    ticketNumber: 11,
    title: 'Calibración de impresora térmica de laboratorio',
    description:
      'Las etiquetas de códigos de barras salen desplazadas 3 mm respecto al troquel.',
    status: TicketStatus.WAITING_CLIENT,
    priority: TicketPriority.MEDIUM,
    category: TicketCategory.HARDWARE,
    createdByEmail: 'multi.org@nexoit.local',
    requesterEmail: null,
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'CSUR-PRT-004',
    resolvedOffsetDays: null,
    closedOffsetDays: null,
  },
  {
    key: 'alpha-12',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-clinica-sur',
    ticketNumber: 12,
    title: 'Auditoría de permisos en servidor historia clínica',
    description:
      'Solicitud de revisión trimestral de cuentas privilegiadas y accesos RDP.',
    status: TicketStatus.OPEN,
    priority: TicketPriority.HIGH,
    category: TicketCategory.ACCESS,
    createdByEmail: 'msp.admin@alpha.local',
    requesterEmail: 'multi.org@nexoit.local',
    assignedToEmail: null,
    assetTag: 'CSUR-SRV-001',
    resolvedOffsetDays: null,
    closedOffsetDays: null,
  },

  // client-beta-uno (2 tickets en MSP Beta: 1..2)
  {
    key: 'beta-1',
    mspSlug: 'nexoit-msp-beta',
    organizationSlug: 'client-beta-uno',
    ticketNumber: 1,
    title: 'Sincronización lenta de gestor documental jurídico',
    description:
      'La carpeta compartida tarda en indexar expedientes nuevos en MacBook Pro.',
    status: TicketStatus.IN_PROGRESS,
    priority: TicketPriority.MEDIUM,
    category: TicketCategory.SOFTWARE,
    createdByEmail: 'msp.admin@beta.local',
    requesterEmail: null,
    assignedToEmail: 'msp.admin@beta.local',
    assetTag: 'BETA-LAP-001',
    resolvedOffsetDays: null,
    closedOffsetDays: null,
  },
  {
    key: 'beta-2',
    mspSlug: 'nexoit-msp-beta',
    organizationSlug: 'client-beta-uno',
    ticketNumber: 2,
    title: 'Solicitud de respaldo externo cifrado',
    description:
      'Configurar copia semanal fuera de sitio para documentación notarial.',
    status: TicketStatus.CLOSED,
    priority: TicketPriority.LOW,
    category: TicketCategory.OTHER,
    createdByEmail: 'msp.admin@beta.local',
    requesterEmail: null,
    assignedToEmail: 'msp.admin@beta.local',
    assetTag: null,
    resolvedOffsetDays: -4,
    closedOffsetDays: -3,
  },
];

const TICKET_COMMENT_DEFINITIONS: readonly TicketCommentSeedInput[] = [
  {
    id: SEED_UUIDS.ticketComments.tkt1PublicClient,
    ticketKey: 'alpha-1',
    authorEmail: 'client.user@acme.local',
    body: 'Adjuntamos horario aproximado del incidente: hoy entre las 10:15 y 10:40 hs.',
    isInternal: false,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt1InternalTech,
    ticketKey: 'alpha-1',
    authorEmail: 'msp.tech@alpha.local',
    body: '[Interno MSP] Se detectó bloqueo en tabla de remitos por índice fragmentado; planificar reindexación fuera de horario.',
    isInternal: true,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt1PublicTechResolve,
    ticketKey: 'alpha-1',
    authorEmail: 'msp.tech@alpha.local',
    body: 'Optimizamos las consultas del ERP y validamos tiempos de respuesta normales. Por favor confirmen cierre.',
    isInternal: false,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt2PublicClient,
    ticketKey: 'alpha-2',
    authorEmail: 'client.admin@acme.local',
    body: 'El depósito norte volvió a quedarse sin enlace hace 10 minutos.',
    isInternal: false,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt2InternalTech,
    ticketKey: 'alpha-2',
    authorEmail: 'msp.tech@alpha.local',
    body: '[Interno MSP] Logs del FortiGate muestran DPD timeout en ISP secundario; revisando MTU de la interfaz WAN2.',
    isInternal: true,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt2PublicTech,
    ticketKey: 'alpha-2',
    authorEmail: 'msp.tech@alpha.local',
    body: 'Estamos ajustando los parámetros de keepalive del túnel VPN y monitoreando estabilidad.',
    isInternal: false,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt3PublicTech,
    ticketKey: 'alpha-3',
    authorEmail: 'msp.tech@alpha.local',
    body: 'Necesitamos coordinar ventana de 2 horas para limpieza térmica y reemplazo de pasta disipadora.',
    isInternal: false,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt3InternalAdmin,
    ticketKey: 'alpha-3',
    authorEmail: 'msp.admin@alpha.local',
    body: '[Interno MSP] Verificar garantía vigente con HP antes de abrir chasis.',
    isInternal: true,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt4PublicClient,
    ticketKey: 'alpha-4',
    authorEmail: 'client.admin@acme.local',
    body: 'El ingreso del analista está previsto para el próximo lunes a primera hora.',
    isInternal: false,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt4InternalTech,
    ticketKey: 'alpha-4',
    authorEmail: 'msp.tech@alpha.local',
    body: '[Interno MSP] Pendiente de aprobación de rol en Azure AD por parte del MSP Admin.',
    isInternal: true,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt5PublicTech,
    ticketKey: 'alpha-5',
    authorEmail: 'msp.tech@alpha.local',
    body: 'Se limpiaron los rodillos de la bandeja 2 y se realizaron 20 pruebas de impresión dúplex sin atascos.',
    isInternal: false,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt5PublicClientConfirm,
    ticketKey: 'alpha-5',
    authorEmail: 'client.user@acme.local',
    body: 'Confirmado, ya funciona correctamente. Muchas gracias.',
    isInternal: false,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt6PublicClient,
    ticketKey: 'alpha-6',
    authorEmail: 'client.user@acme.local',
    body: 'El mensaje exacto es "Untrusted Root Certificate" al abrir la app de depósito.',
    isInternal: false,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt6InternalTech,
    ticketKey: 'alpha-6',
    authorEmail: 'msp.tech@alpha.local',
    body: '[Interno MSP] El certificado raíz interno venció; regenerar cadena y distribuir vía MDM.',
    isInternal: true,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt7PublicTech,
    ticketKey: 'alpha-7',
    authorEmail: 'msp.tech@alpha.local',
    body: 'Preparamos el informe con las políticas de retención actuales para revisarlo en la reunión semanal.',
    isInternal: false,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt8PublicClient,
    ticketKey: 'alpha-8',
    authorEmail: 'client.user@acme.local',
    body: 'Confirmamos que el ícono del agente volvió a figurar en verde.',
    isInternal: false,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt10PublicClient,
    ticketKey: 'alpha-10',
    authorEmail: 'multi.org@nexoit.local',
    body: 'La temperatura ambiente del rack se mantiene estable en 22 °C.',
    isInternal: false,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt10InternalTech,
    ticketKey: 'alpha-10',
    authorEmail: 'msp.tech@alpha.local',
    body: '[Interno MSP] Repuesto de módulo de ventilación Cisco pedido al proveedor.',
    isInternal: true,
  },
  {
    id: SEED_UUIDS.ticketComments.tkt11PublicTech,
    ticketKey: 'alpha-11',
    authorEmail: 'msp.tech@alpha.local',
    body: 'Por favor confirmar si el rollo actual de etiquetas es de 50x25 mm para enviar perfil actualizado.',
    isInternal: false,
  },
  {
    id: SEED_UUIDS.ticketComments.tktBeta1PublicAdmin,
    ticketKey: 'beta-1',
    authorEmail: 'msp.admin@beta.local',
    body: 'Reindexando biblioteca local y ajustando exclusiones de sincronización.',
    isInternal: false,
  },
];

export async function seedTicketsAndComments(
  manager: EntityManager,
  organizations: SeededOrganizations,
  users: SeededUsers,
  assets: SeededAssets,
): Promise<{
  tickets: SeededTickets;
  counters: SeedCounter[];
}> {
  const ticketRepo = manager.getRepository(Ticket);
  const commentRepo = manager.getRepository(TicketComment);

  const ticketsCounter: SeedCounter = {
    entity: 'Ticket',
    created: 0,
    skipped: 0,
  };
  const commentsCounter: SeedCounter = {
    entity: 'TicketComment',
    created: 0,
    skipped: 0,
  };

  const tickets = {} as SeededTickets;

  for (const def of TICKET_DEFINITIONS) {
    const mspId = organizations[def.mspSlug].id;
    const organizationId = organizations[def.organizationSlug].id;

    const existing = await ticketRepo.findOne({
      where: { mspId, ticketNumber: def.ticketNumber },
      withDeleted: true,
    });

    if (existing) {
      tickets[def.key] = existing;
      ticketsCounter.skipped += 1;
      continue;
    }

    const code = `TKT-${String(def.ticketNumber).padStart(4, '0')}`;
    const isClosed = def.status === TicketStatus.CLOSED;
    const isResolvedOrClosed =
      def.status === TicketStatus.RESOLVED || isClosed;

    const resolvedAt =
      isResolvedOrClosed && def.resolvedOffsetDays !== null
        ? daysFromNow(def.resolvedOffsetDays)
        : null;
    const closedAt =
      isClosed && def.closedOffsetDays !== null
        ? daysFromNow(def.closedOffsetDays)
        : null;

    const entity = ticketRepo.create({
      mspId,
      organizationId,
      ticketNumber: def.ticketNumber,
      code,
      title: def.title,
      description: def.description,
      status: def.status,
      priority: def.priority,
      category: def.category,
      createdByUserId: users[def.createdByEmail].id,
      requesterId: def.requesterEmail ? users[def.requesterEmail].id : null,
      assignedToId: def.assignedToEmail ? users[def.assignedToEmail].id : null,
      assetId: def.assetTag ? assets[def.assetTag].id : null,
      resolvedAt,
      closedAt,
    });

    tickets[def.key] = await ticketRepo.save(entity);
    ticketsCounter.created += 1;
  }

  for (const def of TICKET_COMMENT_DEFINITIONS) {
    const existing = await commentRepo.findOne({
      where: { id: def.id },
    });

    if (existing) {
      commentsCounter.skipped += 1;
      continue;
    }

    const ticket = tickets[def.ticketKey];
    const entity = commentRepo.create({
      id: def.id,
      ticketId: ticket.id,
      organizationId: ticket.organizationId,
      authorUserId: users[def.authorEmail].id,
      body: def.body,
      isInternal: def.isInternal,
    });

    await commentRepo.save(entity);
    commentsCounter.created += 1;
  }

  return {
    tickets,
    counters: [ticketsCounter, commentsCounter],
  };
}
