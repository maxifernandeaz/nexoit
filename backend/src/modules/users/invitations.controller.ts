import {
  Body,
  Controller,
  Get,
  Header,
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
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentAuth } from '../../common/decorators/current-auth.decorator.js';
import type { AuthContext } from '../../common/types/auth-context.js';
import { CreateInvitationDto } from './dto/create-invitation.dto.js';
import {
  CreateInvitationResponseDto,
  InvitationListResponseDto,
} from './dto/invitation-response.dto.js';
import { ListInvitationsQueryDto } from './dto/list-invitations-query.dto.js';
import { InvitationsService } from './invitations.service.js';
import type { UserRequestContext } from './user-scope.service.js';

@ApiTags('Invitations')
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Post()
  @ApiBearerAuth('bearerAuth')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Crear invitación',
    description:
      'Crea una invitación para incorporar un usuario a la organización objetivo. Retorna el token en claro una única vez.',
  })
  @ApiCreatedResponse({
    description: 'Invitación creada exitosamente',
    type: CreateInvitationResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Datos de entrada inválidos' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({ description: 'Organización no encontrada' })
  @ApiConflictResponse({
    description:
      'Organización suspendida, usuario inactivo/plataforma/eliminado o membership existente',
  })
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateInvitationDto,
    @Req() req: Request,
  ): Promise<CreateInvitationResponseDto> {
    const context: UserRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
    return this.invitationsService.create(auth, dto, context);
  }

  @Get()
  @ApiBearerAuth('bearerAuth')
  @ApiOperation({
    summary: 'Listar invitaciones',
    description:
      'Lista invitaciones paginadas de la organización objetivo con filtro por estado calculado.',
  })
  @ApiOkResponse({
    description: 'Listado paginado de invitaciones',
    type: InvitationListResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Parámetros de consulta inválidos' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({ description: 'Organización no encontrada' })
  async list(
    @CurrentAuth() auth: AuthContext,
    @Query() query: ListInvitationsQueryDto,
    @Req() req: Request,
  ): Promise<InvitationListResponseDto> {
    const context: UserRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
    return this.invitationsService.list(auth, query, context);
  }
}
