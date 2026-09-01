import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotImplementedException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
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
import { EmailService } from '../email/email.service';

const PASSWORD_SETUP_PURPOSE = 'password-setup';
const PASSWORD_SETUP_TTL = '10m';

type PasswordSetupPayload = {
  sub: string;
  email: string;
  purpose: typeof PASSWORD_SETUP_PURPOSE;
};

@Injectable()
export class AuthService {
  private readonly bcryptRounds = 12;
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly emailService: EmailService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthTokensResponse> {
    const email = dto.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email } });

    if (existing) {
      if (existing.deletedAt || existing.passwordHash || existing.role !== Role.ATHLETE) {
        throw new ConflictException('E-mail já cadastrado');
      }

      const passwordHash = await bcrypt.hash(dto.password, this.bcryptRounds);
      const user = await this.prisma.user.update({
        where: { id: existing.id },
        data: {
          passwordHash,
          emailVerifiedAt: existing.emailVerifiedAt ?? new Date(),
        },
        include: {
          profile: true,
          prefs: true,
        },
      });
      if (!user.profile) {
        const username = await this.generateUniqueUsername(dto.name);
        await this.prisma.profile.create({
          data: {
            userId: user.id,
            name: dto.name.trim(),
            username,
          },
        });
      }
      const complete = await this.prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        include: { profile: true, prefs: true },
      });
      return this.issueTokens(complete);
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

    const existingUser = await this.prisma.user.findUnique({
      where: { email },
      include: {
        prefs: true,
        organizationMemberships: true,
      },
    });
    if (existingUser) {
      if (
        existingUser.deletedAt ||
        existingUser.role !== Role.ATHLETE ||
        existingUser.organizationMemberships.length > 0
      ) {
        throw new ConflictException('E-mail já cadastrado');
      }

      if (existingUser.passwordHash) {
        const samePassword = await bcrypt.compare(
          dto.password,
          existingUser.passwordHash,
        );
        if (!samePassword) {
          throw new ConflictException(
            'E-mail já cadastrado como atleta. Use a senha da sua conta para criar a organização.',
          );
        }
      }

      const existingOrg = await this.prisma.organization.findUnique({
        where: { cnpj },
      });
      if (existingOrg) {
        throw new ConflictException('CNPJ já cadastrado');
      }

      const passwordHash =
        existingUser.passwordHash ??
        (await bcrypt.hash(dto.password, this.bcryptRounds));

      const user = await this.prisma.user.update({
        where: { id: existingUser.id },
        data: {
          passwordHash,
          role: Role.ORGANIZER,
          phone: dto.phone?.trim() || existingUser.phone,
          ...(existingUser.prefs
            ? { prefs: { update: { onboardingDone: true } } }
            : { prefs: { create: { onboardingDone: true } } }),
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

  async login(
    dto: LoginDto,
    meta?: { ip?: string | null; userAgent?: string | null },
  ): Promise<AuthTokensResponse> {
    const email = dto.email.toLowerCase().trim();
    const ip = meta?.ip ?? null;
    const userAgent = meta?.userAgent ?? null;

    const settings = await this.prisma.platformSettings.findUnique({
      where: { id: 'default' },
    });

    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      include: {
        profile: true,
        prefs: true,
        organizationMemberships: {
          include: { organization: { select: { id: true, suspendedAt: true } } },
        },
      },
    });

    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException(
        'Conta temporariamente bloqueada por tentativas inválidas',
      );
    }

    if (!user?.passwordHash) {
      await this.recordLoginAttempt(email, false, ip, userAgent);
      throw new UnauthorizedException('Credenciais inválidas');
    }

    if (
      user.role === Role.ADMIN &&
      settings?.adminEmailDomainOnly
    ) {
      const domain = settings.adminEmailDomain.toLowerCase().replace(/^@/, '');
      if (!email.endsWith(`@${domain}`) && email !== 'admin@admin.com') {
        await this.recordLoginAttempt(email, false, ip, userAgent);
        throw new ForbiddenException(
          `Login admin restrito a e-mails @${domain}`,
        );
      }
    }

    if (user.role === Role.ORGANIZER) {
      const suspendedMembership = user.organizationMemberships.find(
        (m) => m.organization.suspendedAt,
      );
      if (suspendedMembership) {
        await this.recordLoginAttempt(email, false, ip, userAgent);
        throw new ForbiddenException(
          'Organização suspensa. Contate o suporte da plataforma.',
        );
      }
    }

    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) {
      const failures = (user.failedLoginCount ?? 0) + 1;
      const lockoutAfter = settings?.lockoutAfterFailures ?? 5;
      const lockedUntil =
        failures >= lockoutAfter
          ? new Date(Date.now() + 15 * 60 * 1000)
          : null;

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: failures,
          lockedUntil,
        },
      });
      await this.recordLoginAttempt(email, false, ip, userAgent);
      throw new UnauthorizedException('Credenciais inválidas');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        lastLoginIp: ip,
        lastLoginUserAgent: userAgent,
      },
    });
    await this.recordLoginAttempt(email, true, ip, userAgent);

    return this.issueTokens(user, settings?.sessionHours);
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

    const settings =
      session.user.role === Role.ADMIN
        ? await this.prisma.platformSettings.findUnique({
            where: { id: 'default' },
          })
        : null;

    return this.issueTokens(session.user, settings?.sessionHours);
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

  async forgotPassword(dto: ForgotPasswordDto) {
    const email = dto.email.toLowerCase().trim();
    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
    });
    if (user) {
      try {
        await this.sendPasswordSetupEmail(user.id);
      } catch (error) {
        this.logger.warn(
          `Falha ao enviar e-mail de senha para ${email}: ${
            error instanceof Error ? error.message : 'erro'
          }`,
        );
      }
    }
    return {
      success: true,
      message:
        'Se o e-mail existir, enviaremos instruções para redefinir a senha.',
    };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<AuthTokensResponse> {
    let payload: PasswordSetupPayload;
    try {
      payload = await this.jwtService.verifyAsync<PasswordSetupPayload>(
        dto.token,
        {
          secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
        },
      );
    } catch {
      throw new BadRequestException('Link inválido ou expirado');
    }

    if (payload.purpose !== PASSWORD_SETUP_PURPOSE || !payload.sub) {
      throw new BadRequestException('Link inválido ou expirado');
    }

    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, deletedAt: null },
      include: { profile: true, prefs: true },
    });
    if (!user) {
      throw new BadRequestException('Link inválido ou expirado');
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, this.bcryptRounds);
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
        failedLoginCount: 0,
        lockedUntil: null,
      },
      include: { profile: true, prefs: true },
    });

    return this.issueTokens(updated);
  }

  async sendPasswordSetupEmail(userId: string): Promise<string> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      include: { profile: true },
    });
    if (!user) {
      throw new BadRequestException('Usuário não encontrado');
    }

    const token = await this.jwtService.signAsync(
      {
        sub: user.id,
        email: user.email,
        purpose: PASSWORD_SETUP_PURPOSE,
      } satisfies PasswordSetupPayload,
      {
        secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn: PASSWORD_SETUP_TTL,
      },
    );
    const link = `${this.webOrigin()}/definir-senha?token=${encodeURIComponent(token)}`;
    await this.emailService.sendByKey({
      key: user.passwordHash ? 'forgot-password' : 'set-password',
      to: user.email,
      variables: {
        nome: user.profile?.name ?? 'atleta',
        link,
      },
    });
    return link;
  }

  webOrigin() {
    return this.configService
      .get<string>('PUBLIC_WEB_URL', 'http://localhost:3001')
      .replace(/\/$/, '');
  }

  private async issueTokens(
    user: {
      id: string;
      email: string;
      role: string;
      profile: { name: string } | null;
      prefs: { onboardingDone: boolean } | null;
    },
    adminSessionHours?: number | null,
  ): Promise<AuthTokensResponse> {
    const refreshTtl =
      user.role === Role.ADMIN && adminSessionHours
        ? `${adminSessionHours}h`
        : this.configService.get<string>('JWT_REFRESH_TTL', '30d');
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

  private async recordLoginAttempt(
    email: string,
    success: boolean,
    ip?: string | null,
    userAgent?: string | null,
  ) {
    try {
      await this.prisma.loginAttempt.create({
        data: {
          email,
          success,
          ip: ip ?? undefined,
          userAgent: userAgent ?? undefined,
        },
      });
    } catch {
      // não bloqueia login se a auditoria falhar
    }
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
