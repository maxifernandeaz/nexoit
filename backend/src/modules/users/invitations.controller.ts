import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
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
  ApiParam,
  ApiResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentAuth } from '../../common/decorators/current-auth.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import type { AuthContext } from '../../common/types/auth-context.js';
import { AcceptInvitationDto } from './dto/accept-invitation.dto.js';
import { CreateInvitationDto } from './dto/create-invitation.dto.js';
import {
  CreateInvitationResponseDto,
  InvitationListResponseDto,
  InvitationPreviewResponseDto,
  InvitationResponseDto,
} from './dto/invitation-response.dto.js';
import { ListInvitationsQueryDto } from './dto/list-invitations-query.dto.js';
import { PreviewInvitationDto } from './dto/preview-invitation.dto.js';
import { UserMemberResponseDto } from './dto/user-response.dto.js';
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
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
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
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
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

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('bearerAuth')
  @ApiOperation({
    summary: 'Revocar invitación',
    description:
      'Revoca una invitación pendiente. Es idempotente si ya se encontraba revocada (200 OK sin auditoría adicional).',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID v4 de la invitación',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'Invitación revocada (o ya revocada previamente)',
    type: InvitationResponseDto,
  })
  @ApiBadRequestResponse({ description: 'UUID de invitación inválido' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({ description: 'Invitación no encontrada' })
  @ApiConflictResponse({
    description:
      'Organización suspendida, invitación ya aceptada o invitación expirada',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async revoke(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ): Promise<InvitationResponseDto> {
    const context: UserRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
    return this.invitationsService.revoke(auth, id, context);
  }

  @Post('preview')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Previsualizar invitación',
    description:
      'Endpoint público para validar un token de invitación y consultar organización, rol y si el email corresponde a un usuario existente.',
  })
  @ApiOkResponse({
    description: 'Invitación válida',
    type: InvitationPreviewResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Formato de token inválido' })
  @ApiNotFoundResponse({ description: 'Invitación inválida o expirada' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  async preview(
    @Body() dto: PreviewInvitationDto,
  ): Promise<InvitationPreviewResponseDto> {
    return this.invitationsService.preview(dto);
  }

  @Post('accept')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Aceptar invitación',
    description:
      'Endpoint público para aceptar una invitación. Crea el usuario si es nuevo o verifica su contraseña actual si ya existe.',
  })
  @ApiOkResponse({
    description: 'Invitación aceptada exitosamente',
    type: UserMemberResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Datos inválidos o política de contraseña no cumplida',
  })
  @ApiUnauthorizedResponse({ description: 'Credenciales inválidas' })
  @ApiNotFoundResponse({ description: 'Invitación inválida o expirada' })
  @ApiConflictResponse({
    description: 'Conflicto de estado o membership ya existente',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async accept(
    @Body() dto: AcceptInvitationDto,
    @Req() req: Request,
  ): Promise<UserMemberResponseDto> {
    const context: UserRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
    return this.invitationsService.accept(dto, context);
  }
}
