import { Injectable, Logger } from '@nestjs/common';
import { Prisma, SystemLogLevel } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ListSystemLogsQueryDto } from './dto/system-logs.dto';

export type CreateSystemLogInput = {
  level: SystemLogLevel;
  category: string;
  message: string;
  action?: string | null;
  requestId?: string | null;
  method?: string | null;
  path?: string | null;
  statusCode?: number | null;
  actorUserId?: string | null;
  actorEmail?: string | null;
  ip?: string | null;
  resource?: string | null;
  resourceId?: string | null;
  metadata?: Prisma.InputJsonValue | null;
};

@Injectable()
export class SystemLogsService {
  private readonly logger = new Logger(SystemLogsService.name);

  constructor(private readonly prisma: PrismaService) {}

  record(entry: CreateSystemLogInput): void {
    void this.prisma.systemLog
      .create({
        data: {
          level: entry.level,
          category: entry.category,
          action: entry.action ?? null,
          message: entry.message.slice(0, 2000),
          requestId: entry.requestId ?? null,
          method: entry.method ?? null,
          path: entry.path ? entry.path.slice(0, 500) : null,
          statusCode: entry.statusCode ?? null,
          actorUserId: entry.actorUserId ?? null,
          actorEmail: entry.actorEmail ?? null,
          ip: entry.ip ?? null,
          resource: entry.resource ?? null,
          resourceId: entry.resourceId ?? null,
          metadata: entry.metadata ?? undefined,
        },
      })
      .catch((error: unknown) => {
        this.logger.error(
          `Falha ao persistir SystemLog: ${
            error instanceof Error ? error.message : 'erro desconhecido'
          }`,
        );
      });
  }

  async list(query: ListSystemLogsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 30;
    const where: Prisma.SystemLogWhereInput = {};

    if (query.level) {
      where.level = query.level;
    }

    if (query.category?.trim()) {
      where.category = query.category.trim();
    }

    if (query.q?.trim()) {
      const q = query.q.trim();
      where.OR = [
        { message: { contains: q, mode: 'insensitive' } },
        { action: { contains: q, mode: 'insensitive' } },
        { path: { contains: q, mode: 'insensitive' } },
        { requestId: { contains: q, mode: 'insensitive' } },
        { actorEmail: { contains: q, mode: 'insensitive' } },
        { actorUserId: { contains: q, mode: 'insensitive' } },
        { ip: { contains: q, mode: 'insensitive' } },
        { resourceId: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [total, rows] = await Promise.all([
      this.prisma.systemLog.count({ where }),
      this.prisma.systemLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((row) => ({
        id: row.id,
        level: row.level,
        category: row.category,
        action: row.action,
        message: row.message,
        requestId: row.requestId,
        method: row.method,
        path: row.path,
        statusCode: row.statusCode,
        actorUserId: row.actorUserId,
        actorEmail: row.actorEmail,
        ip: row.ip,
        resource: row.resource,
        resourceId: row.resourceId,
        metadata: row.metadata,
        createdAt: row.createdAt.toISOString(),
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }
}
