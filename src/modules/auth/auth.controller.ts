import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import {
  MessageResponseDto,
  SuccessResponseDto,
} from '../../common/dto/api-response.dto';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import {
  clearAuthCookies,
  REFRESH_TOKEN_COOKIE,
} from './auth-cookies';
import { AuthService } from './auth.service';
import {
  AuthMeResponseDto,
  AuthTokensResponseDto,
  OtpSendResponseDto,
} from './dto/auth-response.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { LogoutDto } from './dto/logout.dto';
import { OtpSendDto } from './dto/otp-send.dto';
import { OtpVerifyDto } from './dto/otp-verify.dto';
import { RefreshDto } from './dto/refresh.dto';
import { RegisterOrganizerDto } from './dto/register-organizer.dto';
import { RegisterPhoneDto } from './dto/register-phone.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { SocialLoginDto } from './dto/social-login.dto';
import { AuthCookiesInterceptor } from './interceptors/auth-cookies.interceptor';
import { AuthenticatedUser } from './types/auth.types';
import { extractClientIp } from '../../common/utils/client-ip';

@ApiTags('auth')
@Controller('auth')
@UseInterceptors(AuthCookiesInterceptor)
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @ApiOperation({ summary: 'Cadastro de atleta (nome, e-mail, senha)' })
  @ApiCreatedResponse({ type: AuthTokensResponseDto })
  @ApiResponse({ status: 409, description: 'E-mail já cadastrado' })
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('register/organizer')
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @ApiOperation({
    summary: 'Cadastro de organizador + bootstrap da organização',
  })
  @ApiCreatedResponse({ type: AuthTokensResponseDto })
  @ApiResponse({ status: 409, description: 'E-mail ou CNPJ já cadastrado' })
  registerOrganizer(@Body() dto: RegisterOrganizerDto) {
    return this.authService.registerOrganizer(dto);
  }

  @Post('register/phone')
  @Auth()
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @ApiOperation({ summary: 'Vincular telefone (step 2)' })
  @ApiOkResponse({ type: SuccessResponseDto })
  registerPhone(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RegisterPhoneDto,
  ) {
    return this.authService.registerPhone(user, dto);
  }

  @Post('otp/send')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @ApiOperation({ summary: 'Enviar OTP (e-mail/SMS)' })
  @ApiOkResponse({ type: OtpSendResponseDto })
  sendOtp(@Body() dto: OtpSendDto) {
    return this.authService.sendOtp(dto);
  }

  @Post('otp/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @ApiOperation({ summary: 'Verificar OTP' })
  @ApiOkResponse({ type: AuthTokensResponseDto })
  verifyOtp(@Body() dto: OtpVerifyDto) {
    return this.authService.verifyOtp(dto);
  }

  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @ApiOperation({ summary: 'Login com e-mail e senha' })
  @ApiOkResponse({ type: AuthTokensResponseDto })
  @ApiUnauthorizedResponse({ description: 'Credenciais inválidas' })
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.authService.login(dto, {
      ip: extractClientIp(req),
      userAgent: req.headers['user-agent'] ?? null,
    });
  }

  @Post('social/google')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @ApiOperation({ summary: 'Login/cadastro Google' })
  @ApiOkResponse({ type: AuthTokensResponseDto })
  socialGoogle(@Body() dto: SocialLoginDto) {
    return this.authService.socialGoogle(dto);
  }

  @Post('social/apple')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @ApiOperation({ summary: 'Login/cadastro Apple' })
  @ApiOkResponse({ type: AuthTokensResponseDto })
  socialApple(@Body() dto: SocialLoginDto) {
    return this.authService.socialApple(dto);
  }

  @Post('refresh')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @ApiOperation({ summary: 'Renovar access token' })
  @ApiOkResponse({ type: AuthTokensResponseDto })
  refresh(@Req() req: Request, @Body() dto: RefreshDto) {
    const refreshToken =
      dto.refreshToken ??
      (typeof req.cookies?.[REFRESH_TOKEN_COOKIE] === 'string'
        ? req.cookies[REFRESH_TOKEN_COOKIE]
        : undefined);

    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token não informado');
    }

    return this.authService.refresh(refreshToken);
  }

  @Post('logout')
  @HttpCode(200)
  @Auth()
  @ApiOperation({ summary: 'Revogar refresh atual' })
  @ApiOkResponse({ type: SuccessResponseDto })
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: LogoutDto,
  ) {
    const refreshToken =
      dto.refreshToken ??
      (typeof req.cookies?.[REFRESH_TOKEN_COOKIE] === 'string'
        ? req.cookies[REFRESH_TOKEN_COOKIE]
        : undefined);

    if (refreshToken) {
      await this.authService.logout(user, refreshToken);
    }

    clearAuthCookies(res);
    return { success: true };
  }

  @Post('logout-all')
  @HttpCode(200)
  @Auth()
  @ApiOperation({ summary: 'Revogar todas as sessões' })
  @ApiOkResponse({ type: SuccessResponseDto })
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.logoutAll(user);
    clearAuthCookies(res);
    return result;
  }

  @Post('forgot-password')
  @HttpCode(200)
  @Throttle({ default: { limit: 3, ttl: 3_600_000 } })
  @ApiOperation({ summary: 'Disparar reset (resposta genérica)' })
  @ApiOkResponse({ type: MessageResponseDto })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Post('reset-password')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @ApiOperation({ summary: 'Nova senha via token/OTP' })
  @ApiOkResponse({ type: AuthTokensResponseDto })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Get('me')
  @Auth()
  @ApiOperation({ summary: 'Usuário autenticado' })
  @ApiOkResponse({ type: AuthMeResponseDto })
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.me(user);
  }
}
