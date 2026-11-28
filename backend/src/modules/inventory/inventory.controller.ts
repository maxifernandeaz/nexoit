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
import {
  AssetListResponseDto,
  AssetResponseDto,
} from './dto/asset-response.dto.js';
import { CreateAssetDto } from './dto/create-asset.dto.js';
import { ListAssetsQueryDto } from './dto/list-assets-query.dto.js';
import { UpdateAssetDto } from './dto/update-asset.dto.js';
import type { InventoryRequestContext } from './inventory-scope.service.js';
import { InventoryService } from './inventory.service.js';

@ApiTags('Assets')
@ApiBearerAuth('bearerAuth')
@Controller('assets')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Post()
  @Roles(Role.MSP_ADMIN, Role.MSP_TECHNICIAN, Role.CLIENT_ADMIN)
  @ApiOperation({
    summary: 'Crear activo de inventario IT',
    description:
      'Registra un activo físico asociado a una organización CLIENT activa. En sesión MSP requiere organizationId en el cuerpo; en sesión CLIENT opera sobre la organización activa.',
  })
  @ApiCreatedResponse({
    description: 'Activo creado exitosamente',
    type: AssetResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Datos inválidos, usuario asignado inactivo/sin membership o inconsistencia entre status y assignedUserId',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({
    description: 'Organización cliente no encontrada o fuera de ámbito',
  })
  @ApiConflictResponse({
    description: 'La organización está suspendida o el assetTag ya está en uso',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateAssetDto,
    @Req() req: Request,
  ): Promise<AssetResponseDto> {
    return this.inventoryService.create(auth, dto, this.buildContext(req));
  }

  @Get()
  @Roles(
    Role.MSP_ADMIN,
    Role.MSP_TECHNICIAN,
    Role.CLIENT_ADMIN,
    Role.CLIENT_USER,
  )
  @ApiOperation({
    summary: 'Listar activos de inventario IT',
    description:
      'Lista activos no eliminados con filtros por organización, categoría, estado, usuario asignado o sin asignar, búsqueda textual y paginación. En sesión MSP agrega todas las organizaciones CLIENT de la MSP.',
  })
  @ApiOkResponse({
    description: 'Listado paginado de activos',
    type: AssetListResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Parámetros de consulta inválidos o filtros assignedUserId y unassigned combinados',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({
    description: 'Organización cliente no encontrada o fuera de ámbito',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async findAll(
    @CurrentAuth() auth: AuthContext,
    @Query() query: ListAssetsQueryDto,
    @Req() req: Request,
  ): Promise<AssetListResponseDto> {
    return this.inventoryService.findAll(auth, query, this.buildContext(req));
  }

  @Get(':id')
  @Roles(
    Role.MSP_ADMIN,
    Role.MSP_TECHNICIAN,
    Role.CLIENT_ADMIN,
    Role.CLIENT_USER,
  )
  @ApiOperation({
    summary: 'Consultar detalle de un activo',
    description:
      'Obtiene el detalle de un activo no eliminado dentro del ámbito del tenant autenticado.',
  })
  @ApiParam({ name: 'id', description: 'UUID v4 del activo', format: 'uuid' })
  @ApiOkResponse({
    description: 'Detalle del activo',
    type: AssetResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Identificador UUID inválido' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({ description: 'Activo no encontrado' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async findOne(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ): Promise<AssetResponseDto> {
    return this.inventoryService.findOne(auth, id, this.buildContext(req));
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.MSP_ADMIN, Role.MSP_TECHNICIAN, Role.CLIENT_ADMIN)
  @ApiOperation({
    summary: 'Actualizar activo de inventario IT',
    description:
      'Actualiza datos generales, estado o asignación de un activo no eliminado. RETIRED es terminal y pasar a IN_STOCK o RETIRED desasigna automáticamente si no se envía assignedUserId.',
  })
  @ApiParam({ name: 'id', description: 'UUID v4 del activo', format: 'uuid' })
  @ApiOkResponse({
    description: 'Activo actualizado (o sin cambios en modo no-op)',
    type: AssetResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Payload vacío o inválido, intento de modificar organizationId, usuario asignado inválido o inconsistencia status/assignedUserId',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({ description: 'Activo no encontrado' })
  @ApiConflictResponse({
    description:
      'Organización suspendida, activo RETIRED o assetTag ya en uso',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateAssetDto,
    @Req() req: Request,
  ): Promise<AssetResponseDto> {
    return this.inventoryService.update(auth, id, dto, this.buildContext(req));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Roles(Role.MSP_ADMIN, Role.CLIENT_ADMIN)
  @ApiOperation({
    summary: 'Eliminar lógicamente un activo',
    description:
      'Realiza la baja lógica de un activo no eliminado, limpia assignedUserId si existía y registra la auditoría correspondiente.',
  })
  @ApiParam({ name: 'id', description: 'UUID v4 del activo', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Activo eliminado lógicamente' })
  @ApiBadRequestResponse({ description: 'Identificador UUID inválido' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({ description: 'Activo no encontrado' })
  @ApiConflictResponse({ description: 'La organización está suspendida' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.inventoryService.remove(auth, id, this.buildContext(req));
  }

  private buildContext(req: Request): InventoryRequestContext {
    return {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
  }
}
