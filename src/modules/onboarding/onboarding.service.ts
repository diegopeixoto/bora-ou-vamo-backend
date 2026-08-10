import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  OnboardingGoalDto,
  OnboardingModalitiesDto,
} from './dto/onboarding.dto';

@Injectable()
export class OnboardingService {
  constructor(private readonly prisma: PrismaService) {}

  async modalities(user: AuthenticatedUser, dto: OnboardingModalitiesDto) {
    await this.ensurePrefs(user.id);
    await this.prisma.userPrefs.update({
      where: { userId: user.id },
      data: {
        onboardingModalities: dto.modalities as unknown as Prisma.InputJsonValue,
      },
    });
    return { success: true };
  }

  async goal(user: AuthenticatedUser, dto: OnboardingGoalDto) {
    await this.ensurePrefs(user.id);
    await this.prisma.userPrefs.update({
      where: { userId: user.id },
      data: { onboardingGoal: dto.goal },
    });
    return { success: true };
  }

  async complete(user: AuthenticatedUser) {
    await this.ensurePrefs(user.id);
    const prefs = await this.prisma.userPrefs.update({
      where: { userId: user.id },
      data: { onboardingDone: true },
    });
    return {
      success: true,
      onboardingDone: prefs.onboardingDone,
    };
  }

  private async ensurePrefs(userId: string) {
    const existing = await this.prisma.userPrefs.findUnique({
      where: { userId },
    });
    if (existing) return existing;

    const found = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
    });
    if (!found) {
      throw new NotFoundException('Usuário não encontrado');
    }

    return this.prisma.userPrefs.create({
      data: { userId },
    });
  }
}
