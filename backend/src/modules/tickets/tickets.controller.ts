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
import { CreateTicketCommentDto } from './dto/create-ticket-comment.dto.js';
import { CreateTicketDto } from './dto/create-ticket.dto.js';
import { ListTicketCommentsQueryDto } from './dto/list-ticket-comments-query.dto.js';
import { ListTicketsQueryDto } from './dto/list-tickets-query.dto.js';
import {
  TicketCommentListResponseDto,
  TicketCommentResponseDto,
} from './dto/ticket-comment-response.dto.js';
import {
  TicketListResponseDto,
  TicketResponseDto,
} from './dto/ticket-response.dto.js';
import { UpdateTicketDto } from './dto/update-ticket.dto.js';
import type { TicketRequestContext } from './tickets-scope.service.js';
import { TicketsService } from './tickets.service.js';

@ApiTags('Tickets')
@ApiBearerAuth('bearerAuth')
@Controller('tickets')
export class TicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Post()
  @Roles(
    Role.MSP_ADMIN,
    Role.MSP_TECHNICIAN,
    Role.CLIENT_ADMIN,
    Role.CLIENT_USER,
  )
  @ApiOperation({
    summary: 'Crear ticket de soporte',
    description:
      'Crea un ticket en estado OPEN con numeración secuencial independiente por MSP (TKT-XXXX). En sesión MSP requiere organizationId en el cuerpo; en sesión CLIENT opera sobre la organización activa y fija requesterId al usuario autenticado.',
  })
  @ApiCreatedResponse({
    description: 'Ticket creado exitosamente',
    type: TicketResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Datos inválidos, organizationId faltante en sesión MSP, o solicitante/técnico/activo inválido',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado (PLATFORM_ADMIN o cliente enviando requesterId/assignedToId)',
  })
  @ApiNotFoundResponse({
    description: 'Organización cliente no encontrada o fuera de ámbito',
  })
  @ApiConflictResponse({
    description:
      'La organización está suspendida o conflicto de numeración al generar el ticket',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateTicketDto,
    @Req() req: Request,
  ): Promise<TicketResponseDto> {
    return this.ticketsService.create(auth, dto, this.buildContext(req));
  }

  @Get()
  @Roles(
    Role.MSP_ADMIN,
    Role.MSP_TECHNICIAN,
    Role.CLIENT_ADMIN,
    Role.CLIENT_USER,
  )
  @ApiOperation({
    summary: 'Listar tickets de soporte',
    description:
      'Lista tickets no eliminados ordenados por createdAt DESC, id DESC con filtros, búsqueda textual y paginación. En sesión MSP agrega todas las organizaciones CLIENT de la MSP; CLIENT_USER solo visualiza tickets donde requesterId coincide con su usuario.',
  })
  @ApiOkResponse({
    description: 'Listado paginado de tickets',
    type: TicketListResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Parámetros de consulta inválidos o filtros assignedToId y unassigned combinados',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado (PLATFORM_ADMIN o CLIENT_USER filtrando por requesterId ajeno)',
  })
  @ApiNotFoundResponse({
    description: 'Organización cliente no encontrada o fuera de ámbito',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async findAll(
    @CurrentAuth() auth: AuthContext,
    @Query() query: ListTicketsQueryDto,
    @Req() req: Request,
  ): Promise<TicketListResponseDto> {
    return this.ticketsService.findAll(auth, query, this.buildContext(req));
  }

  @Get(':id')
  @Roles(
    Role.MSP_ADMIN,
    Role.MSP_TECHNICIAN,
    Role.CLIENT_ADMIN,
    Role.CLIENT_USER,
  )
  @ApiOperation({
    summary: 'Consultar detalle de un ticket',
    description:
      'Obtiene el detalle de un ticket no eliminado dentro del ámbito del tenant autenticado, conservando resúmenes históricos de usuarios o activos dados de baja lógica.',
  })
  @ApiParam({ name: 'id', description: 'UUID v4 del ticket', format: 'uuid' })
  @ApiOkResponse({
    description: 'Detalle del ticket',
    type: TicketResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Identificador UUID inválido' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado (PLATFORM_ADMIN o CLIENT_USER consultando ticket de otro usuario)',
  })
  @ApiNotFoundResponse({ description: 'Ticket no encontrado' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async findOne(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ): Promise<TicketResponseDto> {
    return this.ticketsService.findOne(auth, id, this.buildContext(req));
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @Roles(
    Role.MSP_ADMIN,
    Role.MSP_TECHNICIAN,
    Role.CLIENT_ADMIN,
    Role.CLIENT_USER,
  )
  @ApiOperation({
    summary: 'Actualizar ticket de soporte',
    description:
      'Actualiza datos generales, asignación, activo o estado de un ticket. CLOSED es estrictamente terminal (409). Los roles CLIENT_* solo pueden confirmar cierre (RESOLVED -> CLOSED) o reabrir (RESOLVED -> OPEN).',
  })
  @ApiParam({ name: 'id', description: 'UUID v4 del ticket', format: 'uuid' })
  @ApiOkResponse({
    description: 'Ticket actualizado (o sin cambios en modo no-op)',
    type: TicketResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Payload vacío o inválido, campos inmutables enviados, o técnico/activo inválido',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado (campo o transición no permitida para el rol, o ticket ajeno en CLIENT_USER)',
  })
  @ApiNotFoundResponse({ description: 'Ticket no encontrado' })
  @ApiConflictResponse({
    description:
      'Organización suspendida, ticket en estado CLOSED o transición inválida para el cliente',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateTicketDto,
    @Req() req: Request,
  ): Promise<TicketResponseDto> {
    return this.ticketsService.update(auth, id, dto, this.buildContext(req));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Roles(Role.MSP_ADMIN)
  @ApiOperation({
    summary: 'Eliminar lógicamente un ticket',
    description:
      'Realiza la baja lógica de un ticket no eliminado (exclusivamente MSP_ADMIN) en cualquier estado, preservando los comentarios históricos y sin reutilizar su numeración.',
  })
  @ApiParam({ name: 'id', description: 'UUID v4 del ticket', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Ticket eliminado lógicamente' })
  @ApiBadRequestResponse({ description: 'Identificador UUID inválido' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado (solo MSP_ADMIN)' })
  @ApiNotFoundResponse({ description: 'Ticket no encontrado' })
  @ApiConflictResponse({ description: 'La organización está suspendida' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.ticketsService.remove(auth, id, this.buildContext(req));
  }

  @Get(':id/comments')
  @Roles(
    Role.MSP_ADMIN,
    Role.MSP_TECHNICIAN,
    Role.CLIENT_ADMIN,
    Role.CLIENT_USER,
  )
  @ApiOperation({
    summary: 'Listar comentarios de un ticket',
    description:
      'Lista los comentarios de un ticket ordenados cronológicamente (createdAt ASC, id ASC). Las notas internas (isInternal = true) se excluyen automáticamente para roles CLIENT_*.',
  })
  @ApiParam({ name: 'id', description: 'UUID v4 del ticket', format: 'uuid' })
  @ApiOkResponse({
    description: 'Listado paginado de comentarios del ticket',
    type: TicketCommentListResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Identificador UUID o parámetros de paginación inválidos',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado (PLATFORM_ADMIN o CLIENT_USER consultando ticket ajeno)',
  })
  @ApiNotFoundResponse({ description: 'Ticket no encontrado' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async listComments(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query() query: ListTicketCommentsQueryDto,
    @Req() req: Request,
  ): Promise<TicketCommentListResponseDto> {
    return this.ticketsService.listComments(
      auth,
      id,
      query,
      this.buildContext(req),
    );
  }

  @Post(':id/comments')
  @Roles(
    Role.MSP_ADMIN,
    Role.MSP_TECHNICIAN,
    Role.CLIENT_ADMIN,
    Role.CLIENT_USER,
  )
  @ApiOperation({
    summary: 'Agregar comentario a un ticket',
    description:
      'Agrega un comentario append-only a un ticket abierto o resuelto (prohibido con 409 en estado CLOSED). Las notas internas (isInternal = true) solo pueden crearlas usuarios MSP_ADMIN o MSP_TECHNICIAN.',
  })
  @ApiParam({ name: 'id', description: 'UUID v4 del ticket', format: 'uuid' })
  @ApiCreatedResponse({
    description: 'Comentario agregado exitosamente',
    type: TicketCommentResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Identificador UUID o cuerpo del comentario inválido',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado (PLATFORM_ADMIN, CLIENT_USER en ticket ajeno o CLIENT_* creando nota interna)',
  })
  @ApiNotFoundResponse({ description: 'Ticket no encontrado' })
  @ApiConflictResponse({
    description: 'La organización está suspendida o el ticket está CLOSED',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async addComment(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: CreateTicketCommentDto,
    @Req() req: Request,
  ): Promise<TicketCommentResponseDto> {
    return this.ticketsService.addComment(
      auth,
      id,
      dto,
      this.buildContext(req),
    );
  }

  private buildContext(req: Request): TicketRequestContext {
    return {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
  }
}
