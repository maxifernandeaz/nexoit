import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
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
import { Roles } from '../../common/decorators/roles.decorator.js';
import type { AuthContext } from '../../common/types/auth-context.js';
import { Role } from '../../database/entities/enums.js';
import { AuditQueryService } from './audit-query.service.js';
import type { AuditRequestContext } from './audit-scope.service.js';
import {
  AuditLogListResponseDto,
  AuditLogResponseDto,
} from './dto/audit-log-response.dto.js';
import { ListAuditLogsQueryDto } from './dto/list-audit-logs-query.dto.js';

@ApiTags('Audit')
@ApiBearerAuth('bearerAuth')
@Controller('audit-logs')
@Roles(Role.MSP_ADMIN, Role.CLIENT_ADMIN)
export class AuditController {
  constructor(private readonly auditQueryService: AuditQueryService) {}

  @Get()
  @Roles(Role.MSP_ADMIN, Role.CLIENT_ADMIN)
  @ApiOperation({
    summary: 'Listar registros de auditoría',
    description:
      'Consulta paginada de solo lectura sobre registros de auditoría dentro del ámbito autorizado, ordenada determinísticamente por createdAt DESC, id DESC. Excluye eventos sin organizationId y, para CLIENT_ADMIN, oculta comentarios internos de tickets, IP/User-Agent y correos electrónicos en metadata.',
  })
  @ApiOkResponse({
    description: 'Listado paginado de registros de auditoría',
    type: AuditLogListResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      'Parámetros de consulta inválidos, rango temporal inválido (> 90 días o from > to) o paginación fuera de rango',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({
    description: 'Acceso denegado (solo MSP_ADMIN o CLIENT_ADMIN)',
  })
  @ApiNotFoundResponse({
    description: 'Organización no encontrada o fuera de ámbito',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async findAll(
    @CurrentAuth() auth: AuthContext,
    @Query() query: ListAuditLogsQueryDto,
    @Req() req: Request,
  ): Promise<AuditLogListResponseDto> {
    return this.auditQueryService.list(auth, query, this.buildContext(req));
  }

  @Get(':id')
  @Roles(Role.MSP_ADMIN, Role.CLIENT_ADMIN)
  @ApiOperation({
    summary: 'Consultar detalle de un registro de auditoría',
    description:
      'Obtiene un registro de auditoría individual por UUID v4 dentro del ámbito autorizado, preservando resúmenes de actores y organizaciones dados de baja lógica y aplicando sanitización defensiva según rol.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID v4 del registro de auditoría',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'Detalle del registro de auditoría',
    type: AuditLogResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Identificador UUID inválido' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({
    description: 'Acceso denegado (solo MSP_ADMIN o CLIENT_ADMIN)',
  })
  @ApiNotFoundResponse({
    description: 'Registro de auditoría no encontrado o fuera de ámbito',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async findOne(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ): Promise<AuditLogResponseDto> {
    return this.auditQueryService.findOne(auth, id, this.buildContext(req));
  }

  private buildContext(req: Request): AuditRequestContext {
    return {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
  }
}
