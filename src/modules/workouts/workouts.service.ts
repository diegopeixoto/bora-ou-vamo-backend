import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import {
  StartWorkoutSessionDto,
  WeekWorkoutsQueryDto,
} from './dto/workouts.dto';

const XP_PER_WORKOUT = 50;

type Tx = Prisma.TransactionClient;

@Injectable()
export class WorkoutsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where = { active: true };
    const [total, rows] = await Promise.all([
      this.prisma.workout.count({ where }),
      this.prisma.workout.findMany({
        where,
        include: { exercises: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { title: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((row) => this.toLibraryDto(row)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async week(user: AuthenticatedUser, query: WeekWorkoutsQueryDto) {
    const ref = query.weekOf ? new Date(query.weekOf) : new Date();
    const weekStart = this.startOfWeek(ref);
    const weekEnd = new Date(weekStart);
    weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);

    const sessions = await this.prisma.workoutSession.findMany({
      where: {
        userId: user.id,
        status: 'finished',
        finishedAt: { gte: weekStart, lt: weekEnd },
      },
      include: { workout: true },
      orderBy: { finishedAt: 'asc' },
    });

    const library = await this.prisma.workout.findMany({
      where: { active: true },
      take: 3,
      orderBy: { title: 'asc' },
    });

    const done = sessions.map((session) => ({
      id: session.workoutId,
      title: session.workout.title,
      type: session.workout.type,
      category: session.workout.category,
      scheduledAt: (session.finishedAt ?? session.startedAt).toISOString(),
      durationMinutes: session.durationMinutes ?? session.workout.durationMinutes,
      distanceKm: session.workout.distanceKm,
      calories: session.calories ?? session.workout.calories,
      level: session.workout.level,
      description: session.workout.description,
      status: 'done',
    }));

    const planned = library
      .filter((item) => !done.some((d) => d.id === item.id))
      .map((item) => this.toLibraryDto(item, 'planned'));

    return {
      weekStart: weekStart.toISOString().slice(0, 10),
      workouts: [...done, ...planned],
    };
  }

  async findOne(id: string) {
    const row = await this.prisma.workout.findFirst({
      where: { id, active: true },
      include: { exercises: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!row) throw new NotFoundException('Treino não encontrado');
    return this.toLibraryDto(row);
  }

  async startSession(user: AuthenticatedUser, dto: StartWorkoutSessionDto) {
    const workout = await this.prisma.workout.findFirst({
      where: { id: dto.workoutId, active: true },
    });
    if (!workout) throw new NotFoundException('Treino não encontrado');

    const active = await this.prisma.workoutSession.findFirst({
      where: { userId: user.id, status: 'active' },
    });
    if (active) {
      throw new BadRequestException('Já existe um treino em andamento');
    }

    const session = await this.prisma.workoutSession.create({
      data: {
        userId: user.id,
        workoutId: workout.id,
        status: 'active',
      },
      include: { workout: true },
    });

    return this.toSessionDto(session);
  }

  async finishSession(user: AuthenticatedUser, sessionId: string) {
    const session = await this.prisma.workoutSession.findFirst({
      where: { id: sessionId, userId: user.id },
      include: { workout: true },
    });
    if (!session) throw new NotFoundException('Sessão não encontrada');
    if (session.status === 'finished') {
      return this.toSummaryDto(session);
    }

    const finishedAt = new Date();
    const durationMinutes =
      Math.max(
        1,
        Math.round((finishedAt.getTime() - session.startedAt.getTime()) / 60000),
      ) || session.workout.durationMinutes;
    const calories = session.workout.calories;
    const xpEarned = XP_PER_WORKOUT;

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.workoutSession.update({
        where: { id: session.id },
        data: {
          status: 'finished',
          finishedAt,
          durationMinutes,
          calories,
          xpEarned,
        },
        include: { workout: true },
      });

      await this.addXp(tx, user.id, xpEarned, 'workout_finished', session.id);
      await this.maybeUnlockFirstWorkout(tx, user.id);

      return next;
    });

    return this.toSummaryDto(updated);
  }

  async history(user: AuthenticatedUser) {
    const rows = await this.prisma.workoutSession.findMany({
      where: { userId: user.id, status: 'finished' },
      include: { workout: true },
      orderBy: { finishedAt: 'desc' },
      take: 50,
    });

    return {
      data: rows.map((row) => ({
        id: row.id,
        workoutId: row.workoutId,
        title: row.workout.title,
        when: (row.finishedAt ?? row.startedAt).toISOString(),
        meta: `${row.durationMinutes ?? row.workout.durationMinutes} min · ${row.calories ?? row.workout.calories} kcal`,
        xpEarned: row.xpEarned,
      })),
    };
  }

  async activeSession(user: AuthenticatedUser) {
    const session = await this.prisma.workoutSession.findFirst({
      where: { userId: user.id, status: 'active' },
      include: { workout: true },
    });
    return session ? this.toSessionDto(session) : null;
  }

  private async addXp(
    tx: Tx,
    userId: string,
    amount: number,
    reason: string,
    refId: string,
  ) {
    await tx.xpLedger.create({
      data: {
        userId,
        amount,
        reason,
        refType: 'workout_session',
        refId,
      },
    });

    const stats = await tx.userStats.upsert({
      where: { userId },
      create: {
        userId,
        xp: amount,
        xpGoal: 1000,
        level: 1,
        levelLabel: 'Iniciante',
        streakDays: 1,
        lastWorkoutAt: new Date(),
      },
      update: {
        xp: { increment: amount },
        lastWorkoutAt: new Date(),
        streakDays: { increment: 1 },
      },
    });

    const level = Math.max(1, Math.floor(stats.xp / 1000) + 1);
    const levelLabel =
      level >= 10 ? 'Avançado' : level >= 5 ? 'Intermediário' : 'Iniciante';
    const xpGoal = level * 1000;

    if (
      stats.level !== level ||
      stats.levelLabel !== levelLabel ||
      stats.xpGoal !== xpGoal
    ) {
      await tx.userStats.update({
        where: { userId },
        data: { level, levelLabel, xpGoal },
      });
    }
  }

  private async maybeUnlockFirstWorkout(tx: Tx, userId: string) {
    const achievement = await tx.achievement.findUnique({
      where: { code: 'FIRST_WORKOUT' },
    });
    if (!achievement) return;

    await tx.userAchievement.upsert({
      where: {
        userId_achievementId: {
          userId,
          achievementId: achievement.id,
        },
      },
      create: {
        userId,
        achievementId: achievement.id,
      },
      update: {},
    });
  }

  private toLibraryDto(
    row: {
      id: string;
      title: string;
      type: string;
      category: string;
      durationMinutes: number;
      distanceKm: number | null;
      calories: number;
      level: string;
      description: string | null;
      createdAt: Date;
      exercises?: Array<{
        id: string;
        name: string;
        sets: string;
        reps: string;
        rest: string;
        tip: string | null;
      }>;
    },
    status = 'library',
  ) {
    return {
      id: row.id,
      title: row.title,
      type: row.type,
      category: row.category,
      scheduledAt: row.createdAt.toISOString(),
      durationMinutes: row.durationMinutes,
      distanceKm: row.distanceKm,
      calories: row.calories,
      level: row.level,
      description: row.description,
      status,
      exercises: (row.exercises ?? []).map((item) => ({
        id: item.id,
        name: item.name,
        sets: item.sets,
        reps: item.reps,
        rest: item.rest,
        tip: item.tip,
      })),
    };
  }

  private toSessionDto(session: {
    id: string;
    workoutId: string;
    status: string;
    startedAt: Date;
    finishedAt: Date | null;
    durationMinutes: number | null;
    calories: number | null;
    xpEarned: number;
    workout: { title: string };
  }) {
    return {
      id: session.id,
      workoutId: session.workoutId,
      title: session.workout.title,
      status: session.status,
      startedAt: session.startedAt.toISOString(),
      finishedAt: session.finishedAt?.toISOString() ?? null,
      durationMinutes: session.durationMinutes,
      calories: session.calories,
      xpEarned: session.xpEarned,
    };
  }

  private toSummaryDto(session: {
    id: string;
    finishedAt: Date | null;
    durationMinutes: number | null;
    calories: number | null;
    xpEarned: number;
    workout: { title: string; durationMinutes: number; calories: number };
  }) {
    return {
      sessionId: session.id,
      title: session.workout.title,
      durationMinutes:
        session.durationMinutes ?? session.workout.durationMinutes,
      calories: session.calories ?? session.workout.calories,
      xpEarned: session.xpEarned,
      finishedAt: (session.finishedAt ?? new Date()).toISOString(),
    };
  }

  private startOfWeek(date: Date) {
    const d = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
    );
    const day = d.getUTCDay();
    const diff = day === 0 ? -6 : 1 - day;
    d.setUTCDate(d.getUTCDate() + diff);
    return d;
  }
}
