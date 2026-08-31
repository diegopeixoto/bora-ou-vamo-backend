import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RegistrationStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { UpdateUserProfileDto } from './dto/users.dto';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async me(user: AuthenticatedUser) {
    return this.buildProfile(user.id);
  }

  async updateMe(user: AuthenticatedUser, dto: UpdateUserProfileDto) {
    const current = await this.prisma.user.findFirst({
      where: { id: user.id, deletedAt: null },
      include: { profile: true },
    });

    if (!current?.profile) {
      throw new NotFoundException('Perfil não encontrado');
    }

    if (dto.username && dto.username !== current.profile.username) {
      const taken = await this.prisma.profile.findFirst({
        where: {
          username: dto.username.trim().toLowerCase(),
          NOT: { userId: user.id },
        },
      });
      if (taken) {
        throw new ConflictException('Username já em uso');
      }
    }

    await this.prisma.profile.update({
      where: { userId: user.id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.username !== undefined
          ? { username: dto.username.trim().toLowerCase() }
          : {}),
        ...(dto.bio !== undefined ? { bio: dto.bio } : {}),
        ...(dto.city !== undefined ? { city: dto.city } : {}),
        ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
        ...(dto.privateProfile !== undefined
          ? { privateProfile: dto.privateProfile }
          : {}),
        ...(dto.birthDate !== undefined
          ? { birthDate: dto.birthDate ? new Date(dto.birthDate) : null }
          : {}),
      },
    });

    if (dto.phone !== undefined) {
      const digits = dto.phone?.replace(/\D/g, '') ?? '';
      await this.prisma.user.update({
        where: { id: user.id },
        data: { phone: digits.length > 0 ? digits : null },
      });
    }

    return this.buildProfile(user.id);
  }

  private async buildProfile(userId: string) {
    const found = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      include: { profile: true, prefs: true, stats: true },
    });

    if (!found?.profile) {
      throw new NotFoundException('Perfil não encontrado');
    }

    const eventsCount = await this.prisma.registration.count({
      where: {
        userId,
        status: {
          in: [
            RegistrationStatus.CONFIRMED,
            RegistrationStatus.COMPLETED,
            RegistrationStatus.PAST,
          ],
        },
      },
    });

    const trainingsCount = await this.prisma.workoutSession.count({
      where: { userId, status: 'finished' },
    });

    const stats = found.stats;

    return {
      id: found.id,
      name: found.profile.name,
      username: found.profile.username,
      email: found.email,
      phone: found.phone,
      bio: found.profile.bio,
      city: found.profile.city,
      birthDate: found.profile.birthDate?.toISOString().slice(0, 10) ?? null,
      avatarUrl: found.profile.avatarUrl,
      privateProfile: found.profile.privateProfile,
      level: stats?.levelLabel ?? 'Iniciante',
      xp: stats?.xp ?? 0,
      xpGoal: stats?.xpGoal ?? 1000,
      eventsCount,
      trainingsCount,
      kmCount: 0,
    };
  }
}
