import { Controller, Get, Query, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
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
import type { DashboardRequestContext } from './dashboard-scope.service.js';
import { DashboardService } from './dashboard.service.js';
import { DashboardResponseDto } from './dto/dashboard-response.dto.js';
import { GetDashboardQueryDto } from './dto/get-dashboard-query.dto.js';

@ApiTags('Dashboard')
@ApiBearerAuth('bearerAuth')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get()
  @Roles(
    Role.MSP_ADMIN,
    Role.MSP_TECHNICIAN,
    Role.CLIENT_ADMIN,
    Role.CLIENT_USER,
  )
  @ApiOperation({
    summary: 'Obtener resumen operativo del dashboard',
    description:
      'Devuelve KPIs agregados de organizaciones cliente, activos, tickets y mantenimiento preventivo en un único snapshot de solo lectura. En sesión MSP agrega todas las CLIENT de la MSP o acota por organizationId; en sesión CLIENT restringe al tenant activo (y en CLIENT_USER filtra tickets por solicitante).',
  })
  @ApiOkResponse({
    description: 'Resumen operativo del dashboard generado exitosamente',
    type: DashboardResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Parámetros de consulta inválidos',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado (PLATFORM_ADMIN)' })
  @ApiNotFoundResponse({
    description: 'Organización cliente no encontrada o fuera de ámbito',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async getSummary(
    @CurrentAuth() auth: AuthContext,
    @Query() query: GetDashboardQueryDto,
    @Req() req: Request,
  ): Promise<DashboardResponseDto> {
    return this.dashboardService.getSummary(
      auth,
      query,
      this.buildContext(req),
    );
  }

  private buildContext(req: Request): DashboardRequestContext {
    return {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
  }
}
