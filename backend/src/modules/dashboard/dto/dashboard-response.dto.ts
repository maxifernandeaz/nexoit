import { ApiProperty } from '@nestjs/swagger';
import type { DashboardScope } from '../dashboard-rules.js';

export class DashboardOrganizationsSummaryDto {
  @ApiProperty({
    description: 'Total de organizaciones cliente no eliminadas del MSP',
    example: 5,
    minimum: 0,
  })
  total!: number;

  @ApiProperty({
    description: 'Organizaciones cliente activas del MSP',
    example: 4,
    minimum: 0,
  })
  active!: number;

  @ApiProperty({
    description: 'Organizaciones cliente suspendidas del MSP',
    example: 1,
    minimum: 0,
  })
  suspended!: number;
}

export class DashboardAssetsByStatusDto {
  @ApiProperty({ example: 18, minimum: 0 })
  ACTIVE!: number;

  @ApiProperty({ example: 4, minimum: 0 })
  IN_STOCK!: number;

  @ApiProperty({ example: 2, minimum: 0 })
  IN_MAINTENANCE!: number;

  @ApiProperty({ example: 3, minimum: 0 })
  RETIRED!: number;
}

export class DashboardAssetsByCategoryDto {
  @ApiProperty({ example: 8, minimum: 0 })
  WORKSTATION!: number;

  @ApiProperty({ example: 10, minimum: 0 })
  LAPTOP!: number;

  @ApiProperty({ example: 2, minimum: 0 })
  SERVER!: number;

  @ApiProperty({ example: 3, minimum: 0 })
  NETWORK!: number;

  @ApiProperty({ example: 1, minimum: 0 })
  PRINTER!: number;

  @ApiProperty({ example: 2, minimum: 0 })
  PERIPHERAL!: number;

  @ApiProperty({ example: 1, minimum: 0 })
  MOBILE!: number;

  @ApiProperty({ example: 0, minimum: 0 })
  OTHER!: number;
}

export class DashboardAssetsSummaryDto {
  @ApiProperty({
    description: 'Total de activos no eliminados dentro del ámbito',
    example: 27,
    minimum: 0,
  })
  total!: number;

  @ApiProperty({
    description:
      'Activos no retirados (ACTIVE, IN_STOCK o IN_MAINTENANCE) sin usuario asignado',
    example: 6,
    minimum: 0,
  })
  unassigned!: number;

  @ApiProperty({ type: () => DashboardAssetsByStatusDto })
  byStatus!: DashboardAssetsByStatusDto;

  @ApiProperty({ type: () => DashboardAssetsByCategoryDto })
  byCategory!: DashboardAssetsByCategoryDto;
}

export class DashboardTicketsByStatusDto {
  @ApiProperty({ example: 4, minimum: 0 })
  OPEN!: number;

  @ApiProperty({ example: 3, minimum: 0 })
  IN_PROGRESS!: number;

  @ApiProperty({ example: 1, minimum: 0 })
  WAITING_CLIENT!: number;

  @ApiProperty({ example: 6, minimum: 0 })
  RESOLVED!: number;

  @ApiProperty({ example: 12, minimum: 0 })
  CLOSED!: number;
}

export class DashboardTicketsByPriorityDto {
  @ApiProperty({ example: 2, minimum: 0 })
  LOW!: number;

  @ApiProperty({ example: 3, minimum: 0 })
  MEDIUM!: number;

  @ApiProperty({ example: 2, minimum: 0 })
  HIGH!: number;

  @ApiProperty({ example: 1, minimum: 0 })
  URGENT!: number;
}

export class DashboardTicketsSummaryDto {
  @ApiProperty({
    description: 'Total de tickets visibles no eliminados dentro del ámbito',
    example: 26,
    minimum: 0,
  })
  total!: number;

  @ApiProperty({
    description:
      'Tickets operativos abiertos (OPEN, IN_PROGRESS, WAITING_CLIENT)',
    example: 8,
    minimum: 0,
  })
  open!: number;

  @ApiProperty({
    description: 'Tickets operativos abiertos sin técnico asignado',
    example: 3,
    minimum: 0,
  })
  unassigned!: number;

  @ApiProperty({ type: () => DashboardTicketsByStatusDto })
  byStatus!: DashboardTicketsByStatusDto;

  @ApiProperty({
    description:
      'Distribución por prioridad sobre tickets operativos abiertos',
    type: () => DashboardTicketsByPriorityDto,
  })
  byPriority!: DashboardTicketsByPriorityDto;
}

export class DashboardMaintenanceByStatusDto {
  @ApiProperty({ example: 5, minimum: 0 })
  SCHEDULED!: number;

  @ApiProperty({ example: 2, minimum: 0 })
  IN_PROGRESS!: number;

  @ApiProperty({ example: 9, minimum: 0 })
  COMPLETED!: number;

  @ApiProperty({ example: 1, minimum: 0 })
  CANCELLED!: number;
}

export class DashboardMaintenanceByPriorityDto {
  @ApiProperty({ example: 1, minimum: 0 })
  LOW!: number;

  @ApiProperty({ example: 3, minimum: 0 })
  MEDIUM!: number;

  @ApiProperty({ example: 2, minimum: 0 })
  HIGH!: number;

  @ApiProperty({ example: 1, minimum: 0 })
  URGENT!: number;
}

export class DashboardMaintenanceSummaryDto {
  @ApiProperty({
    description: 'Total de tareas de mantenimiento no eliminadas en el ámbito',
    example: 17,
    minimum: 0,
  })
  total!: number;

  @ApiProperty({
    description:
      'Tareas no terminales (SCHEDULED, IN_PROGRESS) con scheduledAt < generatedAt',
    example: 2,
    minimum: 0,
  })
  overdue!: number;

  @ApiProperty({
    description:
      'Tareas SCHEDULED con scheduledAt entre generatedAt y generatedAt + 7 días',
    example: 3,
    minimum: 0,
  })
  upcoming7d!: number;

  @ApiProperty({
    description:
      'Tareas no terminales (SCHEDULED, IN_PROGRESS) sin técnico asignado',
    example: 1,
    minimum: 0,
  })
  unassigned!: number;

  @ApiProperty({ type: () => DashboardMaintenanceByStatusDto })
  byStatus!: DashboardMaintenanceByStatusDto;

  @ApiProperty({
    description:
      'Distribución por prioridad sobre tareas no terminales (SCHEDULED, IN_PROGRESS)',
    type: () => DashboardMaintenanceByPriorityDto,
  })
  byPriority!: DashboardMaintenanceByPriorityDto;
}

export class DashboardResponseDto {
  @ApiProperty({
    description: 'Ámbito efectivo del resumen operativo',
    enum: ['MSP', 'CLIENT'],
    example: 'MSP',
  })
  scope!: DashboardScope;

  @ApiProperty({
    description:
      'UUID de la organización cliente evaluada o null en vista MSP agregada',
    format: 'uuid',
    nullable: true,
    type: String,
    example: null,
  })
  organizationId!: string | null;

  @ApiProperty({
    description:
      'Instante UTC único capturado al generar el dashboard (ISO 8601)',
    format: 'date-time',
    example: '2026-11-29T12:00:00.000Z',
  })
  generatedAt!: string;

  @ApiProperty({
    description:
      'Resumen de organizaciones cliente cuando scope es MSP; null cuando scope es CLIENT',
    type: () => DashboardOrganizationsSummaryDto,
    nullable: true,
  })
  organizations!: DashboardOrganizationsSummaryDto | null;

  @ApiProperty({ type: () => DashboardAssetsSummaryDto })
  assets!: DashboardAssetsSummaryDto;

  @ApiProperty({ type: () => DashboardTicketsSummaryDto })
  tickets!: DashboardTicketsSummaryDto;

  @ApiProperty({ type: () => DashboardMaintenanceSummaryDto })
  maintenance!: DashboardMaintenanceSummaryDto;
}
