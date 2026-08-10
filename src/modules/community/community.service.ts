import {
  Injectable,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import { Prisma, RegistrationStatus, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { AthletesQueryDto } from './dto/community.dto';

@Injectable()
export class CommunityService {
  constructor(private readonly prisma: PrismaService) {}

  async findAthletes(user: AuthenticatedUser, query: AthletesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where: Prisma.ProfileWhereInput = {
      privateProfile: false,
      user: {
        deletedAt: null,
        role: Role.ATHLETE,
        id: { not: user.id },
      },
    };

    const and: Prisma.ProfileWhereInput[] = [];
    if (query.q?.trim()) {
      const q = query.q.trim();
      and.push({
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { username: { contains: q, mode: 'insensitive' } },
        ],
      });
    }
    if (query.city?.trim()) {
      and.push({ city: { contains: query.city.trim(), mode: 'insensitive' } });
    }
    if (and.length) where.AND = and;

    const [total, rows] = await Promise.all([
      this.prisma.profile.count({ where }),
      this.prisma.profile.findMany({
        where,
        include: {
          user: { include: { stats: true } },
        },
        orderBy: { name: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    const userIds = rows.map((row) => row.userId);
    const [eventCounts, trainingCounts] = await Promise.all([
      this.countEventsByUser(userIds),
      this.countTrainingsByUser(userIds),
    ]);

    return {
      data: rows.map((row) => ({
        id: row.userId,
        name: row.name,
        username: row.username,
        avatarUrl: row.avatarUrl,
        city: row.city,
        bio: row.bio,
        level: row.user.stats?.levelLabel ?? 'Iniciante',
        xp: row.user.stats?.xp ?? 0,
        eventsCount: eventCounts.get(row.userId) ?? 0,
        trainingsCount: trainingCounts.get(row.userId) ?? 0,
        following: false,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async findAthleteById(user: AuthenticatedUser, id: string) {
    const profile = await this.prisma.profile.findFirst({
      where: {
        userId: id,
        user: { deletedAt: null, role: Role.ATHLETE },
        OR: [{ privateProfile: false }, { userId: user.id }],
      },
      include: {
        user: { include: { stats: true } },
      },
    });

    if (!profile) {
      throw new NotFoundException('Atleta não encontrado');
    }

    const [eventsCount, trainingsCount] = await Promise.all([
      this.prisma.registration.count({
        where: {
          userId: id,
          status: {
            in: [
              RegistrationStatus.CONFIRMED,
              RegistrationStatus.COMPLETED,
              RegistrationStatus.PAST,
            ],
          },
        },
      }),
      this.prisma.workoutSession.count({
        where: { userId: id, status: 'finished' },
      }),
    ]);

    return {
      id: profile.userId,
      name: profile.name,
      username: profile.username,
      avatarUrl: profile.avatarUrl,
      city: profile.city,
      bio: profile.bio,
      level: profile.user.stats?.levelLabel ?? 'Iniciante',
      xp: profile.user.stats?.xp ?? 0,
      eventsCount,
      trainingsCount,
      following: false,
    };
  }

  async findRanking(user: AuthenticatedUser, query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where: Prisma.UserStatsWhereInput = {
      user: {
        deletedAt: null,
        prefs: { showOnRanking: true },
      },
    };

    const [total, rows] = await Promise.all([
      this.prisma.userStats.count({ where }),
      this.prisma.userStats.findMany({
        where,
        include: {
          user: { include: { profile: true } },
        },
        orderBy: [{ xp: 'desc' }, { updatedAt: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((row, index) => ({
        position: (page - 1) * limit + index + 1,
        userId: row.userId,
        name: row.user.profile?.name ?? 'Atleta',
        avatarUrl: row.user.profile?.avatarUrl ?? null,
        xp: row.xp,
        isMe: row.userId === user.id,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  private async countEventsByUser(userIds: string[]) {
    const map = new Map<string, number>();
    if (!userIds.length) return map;
    const rows = await this.prisma.registration.groupBy({
      by: ['userId'],
      where: {
        userId: { in: userIds },
        status: {
          in: [
            RegistrationStatus.CONFIRMED,
            RegistrationStatus.COMPLETED,
            RegistrationStatus.PAST,
          ],
        },
      },
      _count: { _all: true },
    });
    for (const row of rows) {
      map.set(row.userId, row._count._all);
    }
    return map;
  }

  private async countTrainingsByUser(userIds: string[]) {
    const map = new Map<string, number>();
    if (!userIds.length) return map;
    const rows = await this.prisma.workoutSession.groupBy({
      by: ['userId'],
      where: { userId: { in: userIds }, status: 'finished' },
      _count: { _all: true },
    });
    for (const row of rows) {
      map.set(row.userId, row._count._all);
    }
    return map;
  }

  notImplemented(operation: string): never {
    throw new NotImplementedException(
      `Community.${operation} ainda não implementado`,
    );
  }
}
