import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import { PrismaService } from '../../prisma/prisma.service';
import { REDIS_CLIENT } from '../../redis/redis.constants';

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis | null,
  ) {}

  check() {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }

  async ready() {
    await this.prisma.$queryRaw`SELECT 1`;

    let redisStatus: 'up' | 'down' | 'skipped' = 'skipped';
    if (this.redis) {
      try {
        const pong = await this.redis.ping();
        redisStatus = pong === 'PONG' ? 'up' : 'down';
      } catch {
        redisStatus = 'down';
      }
    } else if (this.configService.get<string>('REDIS_URL')) {
      redisStatus = 'down';
    }

    return {
      status: redisStatus === 'down' ? 'degraded' : 'ready',
      checks: {
        database: 'up',
        redis: redisStatus,
      },
      timestamp: new Date().toISOString(),
    };
  }
}
