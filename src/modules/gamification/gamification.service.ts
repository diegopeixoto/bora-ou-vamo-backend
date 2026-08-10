import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/types/auth.types';

@Injectable()
export class GamificationService {
  constructor(private readonly prisma: PrismaService) {}

  async me(user: AuthenticatedUser) {
    const stats = await this.prisma.userStats.upsert({
      where: { userId: user.id },
      create: { userId: user.id },
      update: {},
    });

    const betterCount = await this.prisma.userStats.count({
      where: {
        xp: { gt: stats.xp },
        user: {
          deletedAt: null,
          prefs: { showOnRanking: true },
        },
      },
    });

    return {
      level: stats.levelLabel,
      xp: stats.xp,
      xpGoal: stats.xpGoal,
      streakDays: stats.streakDays,
      rankPosition: betterCount + 1,
    };
  }

  async achievements(user: AuthenticatedUser) {
    const [all, unlocked] = await Promise.all([
      this.prisma.achievement.findMany({ orderBy: { title: 'asc' } }),
      this.prisma.userAchievement.findMany({
        where: { userId: user.id },
      }),
    ]);

    const unlockedMap = new Map(
      unlocked.map((item) => [item.achievementId, item.unlockedAt]),
    );

    return {
      data: all.map((item) => ({
        id: item.id,
        code: item.code,
        title: item.title,
        description: item.description,
        unlocked: unlockedMap.has(item.id),
        unlockedAt: unlockedMap.get(item.id)?.toISOString() ?? null,
      })),
    };
  }
}
