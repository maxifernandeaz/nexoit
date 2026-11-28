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
  UseGuards,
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
import type { AuthContext } from '../../common/types/auth-context.js';
import { CreateOrganizationDto } from './dto/create-organization.dto.js';
import { ListOrganizationsQueryDto } from './dto/list-organizations-query.dto.js';
import { OrganizationListResponseDto } from './dto/organization-list-response.dto.js';
import { OrganizationResponseDto } from './dto/organization-response.dto.js';
import { UpdateOrganizationDto } from './dto/update-organization.dto.js';
import { OrganizationAccessGuard } from './guards/organization-access.guard.js';
import {
  type OrganizationRequestContext,
  OrganizationsService,
} from './organizations.service.js';

@ApiTags('Organizations')
@ApiBearerAuth('bearerAuth')
@UseGuards(OrganizationAccessGuard)
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Post()
  @ApiOperation({
    summary: 'Crear organización',
    description:
      'Crea una organización MSP (PLATFORM_ADMIN) o una organización CLIENT asociada a la MSP activa (MSP_ADMIN).',
  })
  @ApiCreatedResponse({
    description: 'Organización creada exitosamente',
    type: OrganizationResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Datos de entrada inválidos o campos prohibidos',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiConflictResponse({ description: 'El slug ya está en uso' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async create(
    @CurrentAuth() authContext: AuthContext,
    @Body() dto: CreateOrganizationDto,
    @Req() req: Request,
  ): Promise<OrganizationResponseDto> {
    const actor = this.organizationsService.deriveActor(authContext);
    const context: OrganizationRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };

    return await this.organizationsService.create(
      actor,
      dto,
      authContext.sessionVersion,
      context,
    );
  }

  @Get()
  @ApiOperation({
    summary: 'Listar organizaciones',
    description:
      'Devuelve el listado paginado de organizaciones dentro del ámbito del actor con orden estable (name ASC, id ASC).',
  })
  @ApiOkResponse({
    description: 'Listado de organizaciones paginado',
    type: OrganizationListResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Parámetros de consulta inválidos' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async list(
    @CurrentAuth() authContext: AuthContext,
    @Query() query: ListOrganizationsQueryDto,
  ): Promise<OrganizationListResponseDto> {
    const actor = this.organizationsService.deriveActor(authContext);
    return await this.organizationsService.list(actor, query);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Detalle de organización',
    description:
      'Obtiene el detalle de una organización específica dentro del ámbito del actor.',
  })
  @ApiParam({
    name: 'id',
    description: 'Identificador UUID v4 de la organización',
    type: String,
  })
  @ApiOkResponse({
    description: 'Organización encontrada',
    type: OrganizationResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Identificador UUID malformado' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({ description: 'Organización no encontrada' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async findOne(
    @CurrentAuth() authContext: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ): Promise<OrganizationResponseDto> {
    const actor = this.organizationsService.deriveActor(authContext);
    const context: OrganizationRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };

    const target = await this.organizationsService.resolveTarget(
      actor,
      id,
      context,
    );

    return this.organizationsService.toResponseDto(target);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Editar organización',
    description:
      'Actualiza el nombre y/o slug de una organización dentro del ámbito del actor. No modifica type, mspId ni status.',
  })
  @ApiParam({
    name: 'id',
    description: 'Identificador UUID v4 de la organización',
    type: String,
  })
  @ApiOkResponse({
    description: 'Organización actualizada',
    type: OrganizationResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Datos inválidos, body vacío, valores null, campos prohibidos o UUID malformado',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({ description: 'Organización no encontrada' })
  @ApiConflictResponse({ description: 'El slug ya está en uso' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async update(
    @CurrentAuth() authContext: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateOrganizationDto,
    @Req() req: Request,
  ): Promise<OrganizationResponseDto> {
    const actor = this.organizationsService.deriveActor(authContext);
    const context: OrganizationRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };

    return await this.organizationsService.update(
      actor,
      id,
      dto,
      authContext.sessionVersion,
      context,
    );
  }

  @Post(':id/suspend')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Suspender organización',
    description:
      'Suspende una organización dentro del ámbito del actor de forma idempotente y revoca sus sesiones activas.',
  })
  @ApiParam({
    name: 'id',
    description: 'Identificador UUID v4 de la organización',
    type: String,
  })
  @ApiOkResponse({
    description: 'Organización suspendida (o ya suspendida)',
    type: OrganizationResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Identificador UUID malformado' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({ description: 'Organización no encontrada' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async suspend(
    @CurrentAuth() authContext: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ): Promise<OrganizationResponseDto> {
    const actor = this.organizationsService.deriveActor(authContext);
    const context: OrganizationRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };

    return await this.organizationsService.suspend(
      actor,
      id,
      authContext.sessionVersion,
      context,
    );
  }

  @Post(':id/reactivate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Reactivar organización',
    description:
      'Reactiva una organización suspendida dentro del ámbito del actor de forma idempotente, sin revocar sesiones ni reactivar CLIENTs en cascada.',
  })
  @ApiParam({
    name: 'id',
    description: 'Identificador UUID v4 de la organización',
    type: String,
  })
  @ApiOkResponse({
    description: 'Organización reactivada (o ya activa)',
    type: OrganizationResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Identificador UUID malformado' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({ description: 'Organización no encontrada' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async reactivate(
    @CurrentAuth() authContext: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ): Promise<OrganizationResponseDto> {
    const actor = this.organizationsService.deriveActor(authContext);
    const context: OrganizationRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };

    return await this.organizationsService.reactivate(
      actor,
      id,
      authContext.sessionVersion,
      context,
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Eliminar organización',
    description:
      'Aplica baja lógica a una organización dentro del ámbito del actor si cumple las precondiciones, revoca sus sesiones activas y conserva el slug reservado.',
  })
  @ApiParam({
    name: 'id',
    description: 'Identificador UUID v4 de la organización',
    type: String,
  })
  @ApiNoContentResponse({
    description: 'Organización eliminada lógicamente',
  })
  @ApiBadRequestResponse({ description: 'Identificador UUID malformado' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({ description: 'Organización no encontrada' })
  @ApiConflictResponse({
    description:
      'La organización tiene empresas cliente asociadas, memberships activas o activos de inventario no eliminados',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async remove(
    @CurrentAuth() authContext: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ): Promise<void> {
    const actor = this.organizationsService.deriveActor(authContext);
    const context: OrganizationRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };

    await this.organizationsService.remove(
      actor,
      id,
      authContext.sessionVersion,
      context,
    );
  }
}
