import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator.js';
import { CsrfGuard } from '../../common/guards/csrf.guard.js';
import { SessionCookieGuard } from '../../common/guards/session-cookie.guard.js';
import { AuthService } from './auth.service.js';
import { LoginDto } from './dto/login.dto.js';
import { OrganizationsResponseDto } from './dto/organization-option.dto.js';
import { SelectOrganizationDto } from './dto/select-organization.dto.js';
import { SessionResponseDto } from './dto/session-response.dto.js';

const REFRESH_TOKEN_COOKIE_NAME = 'nexo_rt';
const REFRESH_TOKEN_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 días

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @SkipThrottle({ default: true, refresh: true })
  @Throttle({
    loginEmail: { limit: 5, ttl: 60000 },
    loginIp: { limit: 20, ttl: 60000 },
  })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Iniciar sesión',
    description:
      'Autentica un usuario mediante email y contraseña. Emite la cookie nexo_rt y retorna la sesión inicial o de plataforma.',
  })
  @ApiOkResponse({
    description: 'Sesión iniciada exitosamente',
    type: SessionResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Cuerpo de la petición inválido o campos no permitidos',
  })
  @ApiUnauthorizedResponse({
    description: 'Credenciales inválidas',
  })
  @ApiTooManyRequestsResponse({
    description: 'Demasiadas solicitudes',
  })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponseDto> {
    const ipAddress = req.ip ?? null;
    const userAgent = req.get('user-agent') ?? null;

    const { session, rawRefreshToken } = await this.authService.login(
      dto,
      ipAddress,
      userAgent,
    );

    if (rawRefreshToken) {
      this.setSessionCookie(res, rawRefreshToken);
    }

    return session;
  }

  @Public()
  @UseGuards(CsrfGuard, SessionCookieGuard)
  @SkipThrottle({ default: true, loginEmail: true, loginIp: true })
  @Throttle({
    refresh: { limit: 30, ttl: 60000 },
  })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Rotar refresh token y renovar sesión',
    description:
      'Valida el refresh token opaco recibido en la cookie nexo_rt, lo rota emitiendo una nueva cookie y retorna la sesión renovada.',
  })
  @ApiCookieAuth('cookieAuth')
  @ApiHeader({
    name: 'X-CSRF-Protection',
    required: true,
    description: 'Cabecera anti-CSRF obligatoria con el valor "1"',
    example: '1',
  })
  @ApiHeader({
    name: 'Origin',
    required: false,
    description:
      'Origen de la petición. Si está presente debe coincidir con la allowlist de CORS_ORIGIN.',
  })
  @ApiOkResponse({
    description: 'Sesión renovada exitosamente y token rotado',
    type: SessionResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Sesión inválida o expirada',
  })
  @ApiForbiddenResponse({
    description: 'Origen no permitido',
  })
  @ApiTooManyRequestsResponse({
    description: 'Demasiadas solicitudes',
  })
  @ApiResponse({
    status: HttpStatus.SERVICE_UNAVAILABLE,
    description: 'Servicio no disponible',
  })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponseDto> {
    const rawRefreshToken = req.cookies?.[REFRESH_TOKEN_COOKIE_NAME];
    const ipAddress = req.ip ?? null;
    const userAgent = req.get('user-agent') ?? null;

    try {
      const { session, rawRefreshToken: newRawToken } =
        await this.authService.refresh(rawRefreshToken, ipAddress, userAgent);

      this.setSessionCookie(res, newRawToken);

      return session;
    } catch (error: unknown) {
      if (error instanceof UnauthorizedException) {
        this.clearSessionCookie(res);
      }
      throw error;
    }
  }

  @Public()
  @UseGuards(SessionCookieGuard)
  @SkipThrottle({ loginEmail: true, loginIp: true, refresh: true })
  @Get('me')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Obtener información de la sesión actual',
    description:
      'Valida la cookie nexo_rt y retorna los datos del usuario, el estado de selección, la organización activa y las organizaciones disponibles.',
  })
  @ApiCookieAuth('cookieAuth')
  @ApiOkResponse({
    description: 'Sesión activa o pendiente obtenida exitosamente',
    type: SessionResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Sesión inválida o expirada',
  })
  async getMe(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponseDto> {
    const rawRefreshToken = req.cookies?.[REFRESH_TOKEN_COOKIE_NAME];

    try {
      return await this.authService.getMe(rawRefreshToken);
    } catch (error: unknown) {
      if (error instanceof UnauthorizedException) {
        this.clearSessionCookie(res);
      }
      throw error;
    }
  }

  @Public()
  @UseGuards(SessionCookieGuard)
  @SkipThrottle({ loginEmail: true, loginIp: true, refresh: true })
  @Get('organizations')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Listar organizaciones seleccionables',
    description:
      'Retorna la lista de organizaciones seleccionables para el usuario autenticado según la cookie nexo_rt y la precedencia de membresías.',
  })
  @ApiCookieAuth('cookieAuth')
  @ApiOkResponse({
    description: 'Lista de organizaciones obtenida exitosamente',
    type: OrganizationsResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: 'Sesión inválida o expirada',
  })
  async getOrganizations(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<OrganizationsResponseDto> {
    const rawRefreshToken = req.cookies?.[REFRESH_TOKEN_COOKIE_NAME];

    try {
      return await this.authService.getOrganizations(rawRefreshToken);
    } catch (error: unknown) {
      if (error instanceof UnauthorizedException) {
        this.clearSessionCookie(res);
      }
      throw error;
    }
  }

  @Public()
  @UseGuards(CsrfGuard, SessionCookieGuard)
  @SkipThrottle({ loginEmail: true, loginIp: true, refresh: true })
  @Post('organizations/select')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Seleccionar organización activa',
    description:
      'Valida la cookie nexo_rt, comprueba el acceso al ámbito de la organización destino, rota el refresh token y emite un access token con el contexto efectivo.',
  })
  @ApiCookieAuth('cookieAuth')
  @ApiHeader({
    name: 'X-CSRF-Protection',
    required: true,
    description: 'Cabecera anti-CSRF obligatoria con el valor "1"',
    example: '1',
  })
  @ApiHeader({
    name: 'Origin',
    required: false,
    description:
      'Origen de la petición. Si está presente debe coincidir con la allowlist de CORS_ORIGIN.',
  })
  @ApiOkResponse({
    description: 'Organización seleccionada exitosamente y token rotado',
    type: SessionResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Cuerpo de la petición inválido o campos no permitidos',
  })
  @ApiUnauthorizedResponse({
    description: 'Sesión inválida o expirada',
  })
  @ApiForbiddenResponse({
    description: 'Origen no permitido',
  })
  @ApiNotFoundResponse({
    description: 'Organización no encontrada',
  })
  @ApiTooManyRequestsResponse({
    description: 'Demasiadas solicitudes',
  })
  @ApiResponse({
    status: HttpStatus.SERVICE_UNAVAILABLE,
    description: 'Servicio no disponible',
  })
  async selectOrganization(
    @Body() dto: SelectOrganizationDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponseDto> {
    const rawRefreshToken = req.cookies?.[REFRESH_TOKEN_COOKIE_NAME];
    const ipAddress = req.ip ?? null;
    const userAgent = req.get('user-agent') ?? null;

    try {
      const { session, rawRefreshToken: newRawToken } =
        await this.authService.selectOrganization(
          rawRefreshToken,
          dto,
          ipAddress,
          userAgent,
        );

      this.setSessionCookie(res, newRawToken);

      return session;
    } catch (error: unknown) {
      if (error instanceof UnauthorizedException) {
        this.clearSessionCookie(res);
      }
      throw error;
    }
  }

  @Public()
  @UseGuards(CsrfGuard)
  @SkipThrottle({ loginEmail: true, loginIp: true, refresh: true })
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Cerrar sesión',
    description:
      'Revoca la familia del refresh token recibido en la cookie nexo_rt y limpia la cookie. Es idempotente y responde 204 aunque la cookie no exista, esté expirada o ya haya sido revocada.',
  })
  @ApiCookieAuth('cookieAuth')
  @ApiHeader({
    name: 'X-CSRF-Protection',
    required: true,
    description: 'Cabecera anti-CSRF obligatoria con el valor "1"',
    example: '1',
  })
  @ApiHeader({
    name: 'Origin',
    required: false,
    description:
      'Origen de la petición. Si está presente debe coincidir con la allowlist de CORS_ORIGIN.',
  })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Sesión cerrada exitosamente',
  })
  @ApiForbiddenResponse({
    description: 'Origen no permitido',
  })
  @ApiTooManyRequestsResponse({
    description: 'Demasiadas solicitudes',
  })
  @ApiResponse({
    status: HttpStatus.SERVICE_UNAVAILABLE,
    description: 'Servicio no disponible',
  })
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const rawRefreshToken = req.cookies?.[REFRESH_TOKEN_COOKIE_NAME];
    const ipAddress = req.ip ?? null;
    const userAgent = req.get('user-agent') ?? null;

    await this.authService.logout(rawRefreshToken, ipAddress, userAgent);

    this.clearSessionCookie(res);
  }

  private setSessionCookie(res: Response, rawToken: string): void {
    res.cookie(REFRESH_TOKEN_COOKIE_NAME, rawToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/auth',
      maxAge: REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
    });
  }

  private clearSessionCookie(res: Response): void {
    res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/auth',
    });
  }
}
