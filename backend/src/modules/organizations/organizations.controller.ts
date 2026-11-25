import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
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
import { ListOrganizationsQueryDto } from './dto/list-organizations-query.dto.js';
import { OrganizationListResponseDto } from './dto/organization-list-response.dto.js';
import { OrganizationResponseDto } from './dto/organization-response.dto.js';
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
}
