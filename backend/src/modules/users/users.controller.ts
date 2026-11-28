import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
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
import { ListUsersQueryDto } from './dto/list-users-query.dto.js';
import { TargetOrganizationQueryDto } from './dto/target-organization-query.dto.js';
import { UpdateMembershipDto } from './dto/update-membership.dto.js';
import {
  UserListResponseDto,
  UserMemberResponseDto,
} from './dto/user-response.dto.js';
import type { UserRequestContext } from './user-scope.service.js';
import { UsersService } from './users.service.js';

@ApiTags('Users')
@ApiBearerAuth('bearerAuth')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @ApiOperation({
    summary: 'Listar usuarios de la organización',
    description:
      'Lista miembros no eliminados de la organización objetivo con filtros por rol, estado de membership, búsqueda por nombre o email y paginación.',
  })
  @ApiOkResponse({
    description: 'Listado paginado de miembros',
    type: UserListResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Parámetros de consulta inválidos' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({ description: 'Organización no encontrada' })
  async list(
    @CurrentAuth() auth: AuthContext,
    @Query() query: ListUsersQueryDto,
    @Req() req: Request,
  ): Promise<UserListResponseDto> {
    const context: UserRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
    return this.usersService.list(auth, query, context);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Obtener detalle de usuario en la organización',
    description:
      'Retorna el detalle de un miembro no eliminado y su membership dentro de la organización objetivo.',
  })
  @ApiOkResponse({
    description: 'Detalle del miembro',
    type: UserMemberResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Parámetros o UUID inválidos' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({
    description: 'Usuario u organización no encontrada',
  })
  async findOne(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query() query: TargetOrganizationQueryDto,
    @Req() req: Request,
  ): Promise<UserMemberResponseDto> {
    const context: UserRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
    return this.usersService.findOne(auth, id, query, context);
  }

  @Patch(':id/membership')
  @ApiOperation({
    summary: 'Actualizar membership de usuario',
    description:
      'Modifica el rol o estado activo de la membership de un usuario en la organización objetivo. Al desactivar, revoca solo las sesiones del usuario afectado.',
  })
  @ApiOkResponse({
    description: 'Membership actualizada (o sin cambios en modo no-op)',
    type: UserMemberResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Datos inválidos, campos null o payload vacío',
  })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({
    description: 'Usuario u organización no encontrada',
  })
  @ApiConflictResponse({
    description:
      'Organización suspendida, auto-modificación prohibida o último MSP_ADMIN activo',
  })
  async updateMembership(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateMembershipDto,
    @Req() req: Request,
  ): Promise<UserMemberResponseDto> {
    const context: UserRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
    return this.usersService.updateMembership(auth, id, dto, context);
  }
}
