import { EntityManager } from 'typeorm';
import {
  MaintenanceFrequency,
  MaintenancePriority,
  MaintenanceStatus,
} from '../../entities/enums.js';
import { MaintenanceTask } from '../../entities/maintenance-task.entity.js';
import { type SeedCounter, daysFromNow } from '../seed-helpers.js';
import type { SeedAssetTag, SeededAssets } from './assets.seed.js';
import type {
  SeedOrganizationSlug,
  SeededOrganizations,
} from './organizations.seed.js';
import type { SeedUserEmail, SeededUsers } from './users-memberships.seed.js';

export type SeedMaintenanceKey =
  | 'alpha-1'
  | 'alpha-2'
  | 'alpha-3'
  | 'alpha-4'
  | 'alpha-5'
  | 'alpha-6'
  | 'alpha-7'
  | 'alpha-8'
  | 'alpha-9'
  | 'beta-1';

export type SeededMaintenanceTasks = Record<SeedMaintenanceKey, MaintenanceTask>;

type MaintenanceSeedInput = {
  key: SeedMaintenanceKey;
  mspSlug: 'nexoit-msp-alpha' | 'nexoit-msp-beta';
  organizationSlug: SeedOrganizationSlug;
  taskNumber: number;
  title: string;
  description: string | null;
  status: MaintenanceStatus;
  priority: MaintenancePriority;
  frequency: MaintenanceFrequency;
  scheduledOffsetDays: number;
  startedOffsetDays: number | null;
  completedOffsetDays: number | null;
  cancelledOffsetDays: number | null;
  completionNotes: string | null;
  cancellationReason: string | null;
  createdByEmail: SeedUserEmail;
  assignedToEmail: SeedUserEmail | null;
  assetTag: SeedAssetTag | null;
};

const MAINTENANCE_DEFINITIONS: readonly MaintenanceSeedInput[] = [
  // client-acme-ar (6 tareas en MSP Alpha: 1..6)
  {
    key: 'alpha-1',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    taskNumber: 1,
    title: 'Parcheo mensual de seguridad en Servidor ERP',
    description:
      'Aplicar actualizaciones críticas de sistema operativo y reiniciar servicios fuera de horario.',
    status: MaintenanceStatus.SCHEDULED,
    priority: MaintenancePriority.HIGH,
    frequency: MaintenanceFrequency.MONTHLY,
    scheduledOffsetDays: -5,
    startedOffsetDays: null,
    completedOffsetDays: null,
    cancelledOffsetDays: null,
    completionNotes: null,
    cancellationReason: null,
    createdByEmail: 'msp.admin@alpha.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'ACME-SRV-001',
  },
  {
    key: 'alpha-2',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    taskNumber: 2,
    title: 'Backup de configuración y revisión de reglas FortiGate',
    description:
      'Exportar configuración cifrada y auditar reglas WAN/VPN vigentes.',
    status: MaintenanceStatus.SCHEDULED,
    priority: MaintenancePriority.MEDIUM,
    frequency: MaintenanceFrequency.QUARTERLY,
    scheduledOffsetDays: -2,
    startedOffsetDays: null,
    completedOffsetDays: null,
    cancelledOffsetDays: null,
    completionNotes: null,
    cancellationReason: null,
    createdByEmail: 'msp.admin@alpha.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'ACME-NET-002',
  },
  {
    key: 'alpha-3',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    taskNumber: 3,
    title: 'Mantenimiento preventivo térmico en EliteBook Logística',
    description:
      'Limpieza de ductos de ventilación y verificación de salud de batería.',
    status: MaintenanceStatus.IN_PROGRESS,
    priority: MaintenancePriority.MEDIUM,
    frequency: MaintenanceFrequency.NONE,
    scheduledOffsetDays: 2,
    startedOffsetDays: 0,
    completedOffsetDays: null,
    cancelledOffsetDays: null,
    completionNotes: null,
    cancellationReason: null,
    createdByEmail: 'msp.tech@alpha.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'ACME-LAP-004',
  },
  {
    key: 'alpha-4',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    taskNumber: 4,
    title: 'Verificación de integridad de copias semanales',
    description: 'Prueba de restauración aleatoria de archivos críticos.',
    status: MaintenanceStatus.SCHEDULED,
    priority: MaintenancePriority.HIGH,
    frequency: MaintenanceFrequency.WEEKLY,
    scheduledOffsetDays: 5,
    startedOffsetDays: null,
    completedOffsetDays: null,
    cancelledOffsetDays: null,
    completionNotes: null,
    cancellationReason: null,
    createdByEmail: 'msp.admin@alpha.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'ACME-SRV-001',
  },
  {
    key: 'alpha-5',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    taskNumber: 5,
    title: 'Limpieza de fusor y actualización de firmware multifunción',
    description: 'Mantenimiento trimestral de impresora de administración.',
    status: MaintenanceStatus.COMPLETED,
    priority: MaintenancePriority.LOW,
    frequency: MaintenanceFrequency.QUARTERLY,
    scheduledOffsetDays: -14,
    startedOffsetDays: -14,
    completedOffsetDays: -14,
    cancelledOffsetDays: null,
    completionNotes:
      'Firmware actualizado a última versión estable y pruebas de impresión ok.',
    cancellationReason: null,
    createdByEmail: 'msp.admin@alpha.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'ACME-PRT-006',
  },
  {
    key: 'alpha-6',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-acme-ar',
    taskNumber: 6,
    title: 'Reemplazo de baterías en UPS Rack antiguo',
    description: 'Cambio preventivo de banco de baterías.',
    status: MaintenanceStatus.CANCELLED,
    priority: MaintenancePriority.LOW,
    frequency: MaintenanceFrequency.NONE,
    scheduledOffsetDays: -3,
    startedOffsetDays: null,
    completedOffsetDays: null,
    cancelledOffsetDays: -3,
    completionNotes: null,
    cancellationReason:
      'Cancelada por baja definitiva del equipo (ACME-OTH-010).',
    createdByEmail: 'msp.admin@alpha.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'ACME-OTH-010',
  },

  // client-clinica-sur (3 tareas en MSP Alpha: 7..9)
  {
    key: 'alpha-7',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-clinica-sur',
    taskNumber: 7,
    title: 'Inspección de fuente redundante en Switch Core Piso 2',
    description: 'Revisar telemetría térmica y estado del módulo de ventilación.',
    status: MaintenanceStatus.SCHEDULED,
    priority: MaintenancePriority.URGENT,
    frequency: MaintenanceFrequency.NONE,
    scheduledOffsetDays: -1,
    startedOffsetDays: null,
    completedOffsetDays: null,
    cancelledOffsetDays: null,
    completionNotes: null,
    cancellationReason: null,
    createdByEmail: 'msp.admin@alpha.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'CSUR-NET-003',
  },
  {
    key: 'alpha-8',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-clinica-sur',
    taskNumber: 8,
    title: 'Renovación anual de certificados TLS Historia Clínica',
    description: 'Emitir e instalar certificado renovado antes del vencimiento.',
    status: MaintenanceStatus.SCHEDULED,
    priority: MaintenancePriority.HIGH,
    frequency: MaintenanceFrequency.YEARLY,
    scheduledOffsetDays: 10,
    startedOffsetDays: null,
    completedOffsetDays: null,
    cancelledOffsetDays: null,
    completionNotes: null,
    cancellationReason: null,
    createdByEmail: 'msp.admin@alpha.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'CSUR-SRV-001',
  },
  {
    key: 'alpha-9',
    mspSlug: 'nexoit-msp-alpha',
    organizationSlug: 'client-clinica-sur',
    taskNumber: 9,
    title: 'Chequeo de disco y antivirus en Workstation Guardia',
    description: 'Verificación SMART y actualización de firmas.',
    status: MaintenanceStatus.COMPLETED,
    priority: MaintenancePriority.MEDIUM,
    frequency: MaintenanceFrequency.MONTHLY,
    scheduledOffsetDays: -7,
    startedOffsetDays: -7,
    completedOffsetDays: -7,
    cancelledOffsetDays: null,
    completionNotes:
      'Disco al 98% de salud, sin amenazas detectadas en escaneo completo.',
    cancellationReason: null,
    createdByEmail: 'msp.tech@alpha.local',
    assignedToEmail: 'msp.tech@alpha.local',
    assetTag: 'CSUR-WKS-002',
  },

  // client-beta-uno (1 tarea en MSP Beta: 1)
  {
    key: 'beta-1',
    mspSlug: 'nexoit-msp-beta',
    organizationSlug: 'client-beta-uno',
    taskNumber: 1,
    title: 'Verificación de encriptación y respaldo en MacBook Socio',
    description: 'Validar estado de FileVault y copia semanal en nube.',
    status: MaintenanceStatus.SCHEDULED,
    priority: MaintenancePriority.MEDIUM,
    frequency: MaintenanceFrequency.QUARTERLY,
    scheduledOffsetDays: 15,
    startedOffsetDays: null,
    completedOffsetDays: null,
    cancelledOffsetDays: null,
    completionNotes: null,
    cancellationReason: null,
    createdByEmail: 'msp.admin@beta.local',
    assignedToEmail: 'msp.admin@beta.local',
    assetTag: 'BETA-LAP-001',
  },
];

export async function seedMaintenanceTasks(
  manager: EntityManager,
  organizations: SeededOrganizations,
  users: SeededUsers,
  assets: SeededAssets,
): Promise<{
  tasks: SeededMaintenanceTasks;
  counter: SeedCounter;
}> {
  const taskRepo = manager.getRepository(MaintenanceTask);
  const counter: SeedCounter = {
    entity: 'MaintenanceTask',
    created: 0,
    skipped: 0,
  };

  const tasks = {} as SeededMaintenanceTasks;

  for (const def of MAINTENANCE_DEFINITIONS) {
    const mspId = organizations[def.mspSlug].id;
    const organizationId = organizations[def.organizationSlug].id;

    const existing = await taskRepo.findOne({
      where: { mspId, taskNumber: def.taskNumber },
      withDeleted: true,
    });

    if (existing) {
      tasks[def.key] = existing;
      counter.skipped += 1;
      continue;
    }

    const code = `MNT-${String(def.taskNumber).padStart(4, '0')}`;
    const isCompleted = def.status === MaintenanceStatus.COMPLETED;
    const isCancelled = def.status === MaintenanceStatus.CANCELLED;

    const entity = taskRepo.create({
      mspId,
      organizationId,
      taskNumber: def.taskNumber,
      code,
      title: def.title,
      description: def.description,
      status: def.status,
      priority: def.priority,
      frequency: def.frequency,
      scheduledAt: daysFromNow(def.scheduledOffsetDays),
      startedAt:
        def.startedOffsetDays !== null
          ? daysFromNow(def.startedOffsetDays)
          : null,
      completedAt:
        isCompleted && def.completedOffsetDays !== null
          ? daysFromNow(def.completedOffsetDays)
          : null,
      cancelledAt:
        isCancelled && def.cancelledOffsetDays !== null
          ? daysFromNow(def.cancelledOffsetDays)
          : null,
      completionNotes: isCompleted ? def.completionNotes : null,
      cancellationReason: isCancelled ? def.cancellationReason : null,
      createdByUserId: users[def.createdByEmail].id,
      assignedToId: def.assignedToEmail ? users[def.assignedToEmail].id : null,
      assetId: def.assetTag ? assets[def.assetTag].id : null,
      previousTaskId: null,
    });

    tasks[def.key] = await taskRepo.save(entity);
    counter.created += 1;
  }

  return { tasks, counter };
}
