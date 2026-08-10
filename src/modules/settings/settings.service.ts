import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  UpdateAppSettingsDto,
  UpdateNotificationSettingsDto,
  UpdatePrivacySettingsDto,
} from './dto/settings.dto';

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getSettings(user: AuthenticatedUser) {
    const prefs = await this.ensurePrefs(user.id);
    const profile = await this.prisma.profile.findUnique({
      where: { userId: user.id },
    });

    return this.toDto(prefs, profile?.privateProfile ?? false);
  }

  async updateApp(user: AuthenticatedUser, dto: UpdateAppSettingsDto) {
    await this.ensurePrefs(user.id);
    const prefs = await this.prisma.userPrefs.update({
      where: { userId: user.id },
      data: {
        ...(dto.language !== undefined ? { language: dto.language } : {}),
        ...(dto.theme !== undefined ? { theme: dto.theme } : {}),
        ...(dto.units !== undefined ? { units: dto.units } : {}),
      },
    });
    const profile = await this.prisma.profile.findUnique({
      where: { userId: user.id },
    });
    return this.toDto(prefs, profile?.privateProfile ?? false);
  }

  async updateNotifications(
    user: AuthenticatedUser,
    dto: UpdateNotificationSettingsDto,
  ) {
    await this.ensurePrefs(user.id);
    const prefs = await this.prisma.userPrefs.update({
      where: { userId: user.id },
      data: {
        ...(dto.pushEnabled !== undefined ? { notifPush: dto.pushEnabled } : {}),
        ...(dto.emailEnabled !== undefined
          ? { notifEmail: dto.emailEnabled }
          : {}),
        ...(dto.eventReminders !== undefined
          ? { notifEventReminders: dto.eventReminders }
          : {}),
        ...(dto.marketing !== undefined
          ? { notifMarketing: dto.marketing }
          : {}),
      },
    });
    const profile = await this.prisma.profile.findUnique({
      where: { userId: user.id },
    });
    return this.toDto(prefs, profile?.privateProfile ?? false);
  }

  async updatePrivacy(user: AuthenticatedUser, dto: UpdatePrivacySettingsDto) {
    await this.ensurePrefs(user.id);

    if (dto.privateProfile !== undefined) {
      await this.prisma.profile.update({
        where: { userId: user.id },
        data: { privateProfile: dto.privateProfile },
      });
    }

    const prefs = await this.prisma.userPrefs.update({
      where: { userId: user.id },
      data: {
        ...(dto.showOnRanking !== undefined
          ? { showOnRanking: dto.showOnRanking }
          : {}),
        ...(dto.allowMessages !== undefined
          ? { allowMessages: dto.allowMessages }
          : {}),
      },
    });

    const profile = await this.prisma.profile.findUnique({
      where: { userId: user.id },
    });
    return this.toDto(prefs, profile?.privateProfile ?? false);
  }

  private async ensurePrefs(userId: string) {
    const existing = await this.prisma.userPrefs.findUnique({
      where: { userId },
    });
    if (existing) return existing;

    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
    });
    if (!user) {
      throw new NotFoundException('Usuário não encontrado');
    }

    return this.prisma.userPrefs.create({
      data: { userId },
    });
  }

  private toDto(
    prefs: {
      language: string;
      theme: string;
      units: string;
      notifPush: boolean;
      notifEmail: boolean;
      notifEventReminders: boolean;
      notifMarketing: boolean;
      showOnRanking: boolean;
      allowMessages: boolean;
    },
    privateProfile: boolean,
  ) {
    return {
      app: {
        language: prefs.language,
        theme: prefs.theme,
        units: prefs.units,
      },
      notifications: {
        pushEnabled: prefs.notifPush,
        emailEnabled: prefs.notifEmail,
        eventReminders: prefs.notifEventReminders,
        marketing: prefs.notifMarketing,
      },
      privacy: {
        privateProfile,
        showOnRanking: prefs.showOnRanking,
        allowMessages: prefs.allowMessages,
      },
    };
  }
}
