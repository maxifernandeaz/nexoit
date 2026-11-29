import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentAuth } from '../../common/decorators/current-auth.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import type { AuthContext } from '../../common/types/auth-context.js';
import { Role } from '../../database/entities/enums.js';
import { CreateMaintenanceTaskDto } from './dto/create-maintenance-task.dto.js';
import { ListMaintenanceTasksQueryDto } from './dto/list-maintenance-tasks-query.dto.js';
import {
  MaintenanceTaskListResponseDto,
  MaintenanceTaskResponseDto,
} from './dto/maintenance-task-response.dto.js';
import { UpdateMaintenanceTaskDto } from './dto/update-maintenance-task.dto.js';
import type { MaintenanceRequestContext } from './maintenance-scope.service.js';
import { MaintenanceService } from './maintenance.service.js';

@ApiTags('Maintenance')
@ApiBearerAuth('bearerAuth')
@Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly maintenanceService: MaintenanceService) {}

  @Post()
  @Roles(Role.MSP_ADMIN, Role.MSP_TECHNICIAN)
  @ApiOperation({
    summary: 'Crear tarea de mantenimiento preventivo',
    description:
      'Crea una tarea de mantenimiento preventivo en estado SCHEDULED con numeración secuencial independiente por MSP (MNT-XXXX). En sesión MSP requiere organizationId en el cuerpo; en sesión CLIENT de personal MSP opera sobre auth.orgId.',
  })
  @ApiCreatedResponse({
    description: 'Tarea de mantenimiento creada exitosamente',
    type: MaintenanceTaskResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Datos inválidos, organizationId faltante en sesión MSP o técnico/activo inválido',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({
    description: 'Acceso denegado (solo MSP_ADMIN o MSP_TECHNICIAN)',
  })
  @ApiNotFoundResponse({
    description: 'Organización cliente no encontrada o fuera de ámbito',
  })
  @ApiConflictResponse({
    description:
      'La organización está suspendida o conflicto de numeración al generar la tarea',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateMaintenanceTaskDto,
    @Req() req: Request,
  ): Promise<MaintenanceTaskResponseDto> {
    return this.maintenanceService.create(auth, dto, this.buildContext(req));
  }

  @Get()
  @Roles(
    Role.MSP_ADMIN,
    Role.MSP_TECHNICIAN,
    Role.CLIENT_ADMIN,
    Role.CLIENT_USER,
  )
  @ApiOperation({
    summary: 'Listar tareas de mantenimiento preventivo',
    description:
      'Lista tareas de mantenimiento no eliminadas ordenadas por scheduledAt ASC, id ASC con filtros, cálculo coherente de isOverdue/overdue, búsqueda textual y paginación. En sesión MSP agrega todas las organizaciones CLIENT de la MSP.',
  })
  @ApiOkResponse({
    description: 'Listado paginado de tareas de mantenimiento',
    type: MaintenanceTaskListResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Parámetros de consulta inválidos o filtros assignedToId y unassigned combinados',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado (PLATFORM_ADMIN)' })
  @ApiNotFoundResponse({
    description: 'Organización cliente no encontrada o fuera de ámbito',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async findAll(
    @CurrentAuth() auth: AuthContext,
    @Query() query: ListMaintenanceTasksQueryDto,
    @Req() req: Request,
  ): Promise<MaintenanceTaskListResponseDto> {
    return this.maintenanceService.findAll(auth, query, this.buildContext(req));
  }

  @Get(':id')
  @Roles(
    Role.MSP_ADMIN,
    Role.MSP_TECHNICIAN,
    Role.CLIENT_ADMIN,
    Role.CLIENT_USER,
  )
  @ApiOperation({
    summary: 'Consultar detalle de una tarea de mantenimiento',
    description:
      'Obtiene el detalle de una tarea de mantenimiento no eliminada dentro del ámbito del tenant autenticado, conservando resúmenes históricos de usuarios, activos u organizaciones dados de baja lógica.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID v4 de la tarea de mantenimiento',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'Detalle de la tarea de mantenimiento',
    type: MaintenanceTaskResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Identificador UUID inválido' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado (PLATFORM_ADMIN)' })
  @ApiNotFoundResponse({ description: 'Tarea de mantenimiento no encontrada' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async findOne(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ): Promise<MaintenanceTaskResponseDto> {
    return this.maintenanceService.findOne(auth, id, this.buildContext(req));
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.MSP_ADMIN, Role.MSP_TECHNICIAN)
  @ApiOperation({
    summary: 'Actualizar tarea de mantenimiento preventivo',
    description:
      'Actualiza datos generales, asignación, activo, estado o notas de una tarea de mantenimiento. COMPLETED y CANCELLED son terminales (409); al completar una tarea recurrente genera automáticamente la siguiente instancia SCHEDULED en UTC.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID v4 de la tarea de mantenimiento',
    format: 'uuid',
  })
  @ApiOkResponse({
    description:
      'Tarea de mantenimiento actualizada (o sin cambios en modo no-op)',
    type: MaintenanceTaskResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Payload vacío o inválido, campos inmutables enviados, técnico/activo inválido o notas incompatibles con el estado resultante',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({
    description: 'Acceso denegado (solo MSP_ADMIN o MSP_TECHNICIAN)',
  })
  @ApiNotFoundResponse({ description: 'Tarea de mantenimiento no encontrada' })
  @ApiConflictResponse({
    description:
      'Organización suspendida, tarea en estado terminal o modificación de scheduledAt con estado resultante distinto de SCHEDULED',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateMaintenanceTaskDto,
    @Req() req: Request,
  ): Promise<MaintenanceTaskResponseDto> {
    return this.maintenanceService.update(
      auth,
      id,
      dto,
      this.buildContext(req),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Roles(Role.MSP_ADMIN)
  @ApiOperation({
    summary: 'Eliminar lógicamente una tarea de mantenimiento',
    description:
      'Realiza la baja lógica de una tarea de mantenimiento no eliminada (exclusivamente MSP_ADMIN) en cualquier estado, preservando el histórico y sin reutilizar su numeración.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID v4 de la tarea de mantenimiento',
    format: 'uuid',
  })
  @ApiNoContentResponse({
    description: 'Tarea de mantenimiento eliminada lógicamente',
  })
  @ApiBadRequestResponse({ description: 'Identificador UUID inválido' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado (solo MSP_ADMIN)' })
  @ApiNotFoundResponse({ description: 'Tarea de mantenimiento no encontrada' })
  @ApiConflictResponse({ description: 'La organización está suspendida' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.maintenanceService.remove(auth, id, this.buildContext(req));
  }

  private buildContext(req: Request): MaintenanceRequestContext {
    return {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
  }
}
