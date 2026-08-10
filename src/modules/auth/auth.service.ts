import { Role } from '@prisma/client';
import {
  ConflictException,
  Injectable,
  NotImplementedException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { OtpSendDto } from './dto/otp-send.dto';
import { OtpVerifyDto } from './dto/otp-verify.dto';
import { RegisterOrganizerDto } from './dto/register-organizer.dto';
import { RegisterPhoneDto } from './dto/register-phone.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { SocialLoginDto } from './dto/social-login.dto';
import {
  AuthenticatedUser,
  AuthTokensResponse,
  JwtPayload,
} from './types/auth.types';

@Injectable()
export class AuthService {
  private readonly bcryptRounds = 12;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthTokensResponse> {
    const email = dto.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email } });

    if (existing) {
      throw new ConflictException('E-mail já cadastrado');
    }

    const passwordHash = await bcrypt.hash(dto.password, this.bcryptRounds);
    const username = await this.generateUniqueUsername(dto.name);

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        role: Role.ATHLETE,
        providers: {
          create: {
            provider: 'LOCAL',
            providerUserId: email,
          },
        },
        profile: {
          create: {
            name: dto.name.trim(),
            username,
          },
        },
        prefs: {
          create: {
            onboardingDone: false,
          },
        },
      },
      include: {
        profile: true,
        prefs: true,
      },
    });

    return this.issueTokens(user);
  }

  async registerOrganizer(dto: RegisterOrganizerDto): Promise<AuthTokensResponse> {
    const email = dto.email.toLowerCase().trim();
    const cnpj = this.normalizeCnpj(dto.cnpj);

    const existingUser = await this.prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      throw new ConflictException('E-mail já cadastrado');
    }

    const existingOrg = await this.prisma.organization.findUnique({
      where: { cnpj },
    });
    if (existingOrg) {
      throw new ConflictException('CNPJ já cadastrado');
    }

    const passwordHash = await bcrypt.hash(dto.password, this.bcryptRounds);
    const username = await this.generateUniqueUsername(dto.name);

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        role: Role.ORGANIZER,
        providers: {
          create: {
            provider: 'LOCAL',
            providerUserId: email,
          },
        },
        profile: {
          create: {
            name: dto.name.trim(),
            username,
          },
        },
        prefs: {
          create: {
            onboardingDone: true,
          },
        },
        organizationMemberships: {
          create: {
            role: 'OWNER',
            organization: {
              create: {
                name: dto.organizationName.trim(),
                cnpj,
                email,
                phone: dto.phone?.trim() || null,
              },
            },
          },
        },
      },
      include: {
        profile: true,
        prefs: true,
      },
    });

    return this.issueTokens(user);
  }

  async login(dto: LoginDto): Promise<AuthTokensResponse> {
    const email = dto.email.toLowerCase().trim();
    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      include: { profile: true, prefs: true },
    });

    if (!user?.passwordHash) {
      throw new UnauthorizedException('Credenciais inválidas');
    }

    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Credenciais inválidas');
    }

    return this.issueTokens(user);
  }

  async refresh(refreshToken: string): Promise<AuthTokensResponse> {
    const payload = this.verifyRefreshToken(refreshToken);
    const tokenHash = this.hashToken(refreshToken);

    const session = await this.prisma.session.findFirst({
      where: {
        id: payload.sessionId,
        userId: payload.sub,
        refreshTokenHash: tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: {
        user: {
          include: { profile: true, prefs: true },
        },
      },
    });

    if (!session || session.user.deletedAt) {
      throw new UnauthorizedException('Refresh token inválido');
    }

    await this.prisma.session.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    return this.issueTokens(session.user);
  }

  async logout(user: AuthenticatedUser, refreshToken: string) {
    const tokenHash = this.hashToken(refreshToken);

    await this.prisma.session.updateMany({
      where: {
        id: user.sessionId,
        userId: user.id,
        refreshTokenHash: tokenHash,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    return { success: true };
  }

  async logoutAll(user: AuthenticatedUser) {
    await this.prisma.session.updateMany({
      where: {
        userId: user.id,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    return { success: true };
  }

  async me(user: AuthenticatedUser) {
    const found = await this.prisma.user.findFirst({
      where: { id: user.id, deletedAt: null },
      include: { profile: true, prefs: true },
    });

    if (!found) {
      throw new UnauthorizedException('Usuário não encontrado');
    }

    return {
      id: found.id,
      email: found.email,
      role: found.role,
      phone: found.phone,
      name: found.profile?.name ?? '',
      username: found.profile?.username ?? '',
      avatarUrl: found.profile?.avatarUrl ?? null,
      onboardingDone: found.prefs?.onboardingDone ?? false,
    };
  }

  async registerPhone(_user: AuthenticatedUser, _dto: RegisterPhoneDto) {
    throw new NotImplementedException(
      'Auth.registerPhone ainda não implementado',
    );
  }

  async sendOtp(_dto: OtpSendDto) {
    return {
      success: true,
      message: 'OTP stub — envio ainda não implementado',
    };
  }

  async verifyOtp(_dto: OtpVerifyDto) {
    throw new NotImplementedException('Auth.verifyOtp ainda não implementado');
  }

  async socialGoogle(_dto: SocialLoginDto) {
    throw new NotImplementedException(
      'Auth.socialGoogle ainda não implementado',
    );
  }

  async socialApple(_dto: SocialLoginDto) {
    throw new NotImplementedException(
      'Auth.socialApple ainda não implementado',
    );
  }

  async forgotPassword(_dto: ForgotPasswordDto) {
    return {
      success: true,
      message:
        'Se o e-mail existir, enviaremos instruções para redefinir a senha.',
    };
  }

  async resetPassword(_dto: ResetPasswordDto) {
    throw new NotImplementedException(
      'Auth.resetPassword ainda não implementado',
    );
  }

  private async issueTokens(user: {
    id: string;
    email: string;
    role: string;
    profile: { name: string } | null;
    prefs: { onboardingDone: boolean } | null;
  }): Promise<AuthTokensResponse> {
    const refreshTtl = this.configService.get<string>('JWT_REFRESH_TTL', '30d');
    const expiresAt = this.resolveExpiryDate(refreshTtl);

    const session = await this.prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: 'pending',
        expiresAt,
      },
    });

    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      sessionId: session.id,
    };

    const accessTtl = this.configService.get<string>('JWT_ACCESS_TTL', '15m');
    const accessSecret = this.configService.getOrThrow<string>(
      'JWT_ACCESS_SECRET',
    );
    const refreshSecret = this.configService.getOrThrow<string>(
      'JWT_REFRESH_SECRET',
    );

    const accessToken = await this.jwtService.signAsync(payload, {
      secret: accessSecret,
      expiresIn: accessTtl as `${number}${'s' | 'm' | 'h' | 'd'}`,
    });

    const refreshToken = await this.jwtService.signAsync(payload, {
      secret: refreshSecret,
      expiresIn: refreshTtl as `${number}${'s' | 'm' | 'h' | 'd'}`,
    });

    await this.prisma.session.update({
      where: { id: session.id },
      data: { refreshTokenHash: this.hashToken(refreshToken) },
    });

    return {
      accessToken,
      refreshToken,
      expiresIn: this.resolveExpirySeconds(accessTtl),
      user: {
        id: user.id,
        name: user.profile?.name ?? '',
        email: user.email,
        role: user.role,
        onboardingDone: user.prefs?.onboardingDone ?? false,
      },
    };
  }

  private verifyRefreshToken(refreshToken: string): JwtPayload {
    try {
      return this.jwtService.verify<JwtPayload>(refreshToken, {
        secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Refresh token inválido');
    }
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private async generateUniqueUsername(name: string) {
    const base = name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 20);

    const prefix = base || 'usuario';

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const suffix = randomBytes(2).toString('hex');
      const username = `${prefix}.${suffix}`;
      const exists = await this.prisma.profile.findUnique({
        where: { username },
      });
      if (!exists) {
        return username;
      }
    }

    return `usuario.${randomBytes(4).toString('hex')}`;
  }

  private normalizeCnpj(cnpj: string) {
    return cnpj.replace(/\D/g, '');
  }

  private resolveExpiryDate(ttl: string) {
    return new Date(Date.now() + this.resolveExpirySeconds(ttl) * 1000);
  }

  private resolveExpirySeconds(ttl: string) {
    const match = /^(\d+)([smhd])$/.exec(ttl);
    if (!match) {
      return 900;
    }

    const value = Number(match[1]);
    const unit = match[2];

    switch (unit) {
      case 's':
        return value;
      case 'm':
        return value * 60;
      case 'h':
        return value * 60 * 60;
      case 'd':
        return value * 60 * 60 * 24;
      default:
        return 900;
    }
  }
}
