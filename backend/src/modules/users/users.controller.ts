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
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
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
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { ListUsersQueryDto } from './dto/list-users-query.dto.js';
import { TargetOrganizationQueryDto } from './dto/target-organization-query.dto.js';
import { UpdateMembershipDto } from './dto/update-membership.dto.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import {
  UpdateProfileResponseDto,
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

  @Patch('me')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Actualizar perfil propio',
    description:
      'Actualiza el nombre completo del usuario autenticado (incluido PLATFORM_ADMIN y sesiones sin organización activa). Es no-op si no hay cambios.',
  })
  @ApiOkResponse({
    description: 'Perfil actualizado (o sin cambios en modo no-op)',
    type: UpdateProfileResponseDto,
  })
  @ApiBadRequestResponse({ description: 'Nombre completo inválido' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiNotFoundResponse({ description: 'Usuario no encontrado' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async updateMe(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: UpdateProfileDto,
    @Req() req: Request,
  ): Promise<UpdateProfileResponseDto> {
    const context: UserRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
    return this.usersService.updateProfile(auth, dto, context);
  }

  @Patch('me/password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cambiar contraseña propia',
    description:
      'Verifica la contraseña actual, valida la política de contraseña, incrementa sessionVersion y revoca todas las familias de refresh tokens activas del usuario.',
  })
  @ApiOkResponse({
    description: 'Contraseña actualizada correctamente',
  })
  @ApiBadRequestResponse({
    description:
      'La nueva contraseña es igual a la actual o no cumple la política de contraseña',
  })
  @ApiUnauthorizedResponse({
    description: 'Contraseña actual incorrecta o sesión inválida',
  })
  @ApiNotFoundResponse({ description: 'Usuario no encontrado' })
  @ApiConflictResponse({
    description: 'El estado de la cuenta cambió durante la operación',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async changeMyPassword(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
  ): Promise<{ message: string }> {
    const context: UserRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
    return this.usersService.changePassword(auth, dto, context);
  }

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
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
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
  @ApiParam({
    name: 'id',
    description: 'UUID v4 del usuario objetivo',
    format: 'uuid',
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
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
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
  @ApiParam({
    name: 'id',
    description: 'UUID v4 del usuario objetivo',
    format: 'uuid',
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
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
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

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Eliminar usuario (baja lógica)',
    description:
      'Realiza la baja lógica global del usuario si no posee memberships fuera del ámbito del actor ni es el último MSP_ADMIN activo. Revoca invitaciones pendientes, incrementa sessionVersion y revoca todas sus sesiones.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID v4 del usuario objetivo',
    format: 'uuid',
  })
  @ApiNoContentResponse({ description: 'Usuario eliminado lógicamente' })
  @ApiBadRequestResponse({ description: 'Parámetros o UUID inválidos' })
  @ApiUnauthorizedResponse({ description: 'Sesión inválida o expirada' })
  @ApiForbiddenResponse({ description: 'Acceso denegado' })
  @ApiNotFoundResponse({
    description: 'Usuario u organización no encontrada',
  })
  @ApiConflictResponse({
    description:
      'Organización suspendida, auto-eliminación prohibida, memberships fuera de ámbito o último MSP_ADMIN activo',
  })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas solicitudes' })
  @ApiResponse({ status: 503, description: 'Servicio no disponible' })
  async remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query() query: TargetOrganizationQueryDto,
    @Req() req: Request,
  ): Promise<void> {
    const context: UserRequestContext = {
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
      method: req.method,
    };
    await this.usersService.remove(auth, id, query, context);
  }
}
