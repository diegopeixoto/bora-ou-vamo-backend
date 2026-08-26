import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { KycStatus, Prisma, Role, SystemLogLevel } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { EmailService } from '../email/email.service';
import { MediaService } from '../media/media.service';
import { ListSystemLogsQueryDto } from '../system-logs/dto/system-logs.dto';
import { SystemLogsService } from '../system-logs/system-logs.service';
import {
  AdminKycQueryDto,
  RegisterAdminDto,
  RejectKycDto,
} from './dto/platform-admin.dto';
import {
  buildKycRejectionMotivo,
  kycDocLabel,
  parseKycDocuments,
  parseKycRejectedDocuments,
  toKycDocumentUrls,
} from './kyc-documents';

@Injectable()
export class PlatformAdminService {
  private readonly logger = new Logger(PlatformAdminService.name);
  private readonly bcryptRounds = 12;

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly systemLogs: SystemLogsService,
    private readonly media: MediaService,
  ) {}

  listLogs(query: ListSystemLogsQueryDto) {
    return this.systemLogs.list(query);
  }

  async listKyc(query: AdminKycQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const status = query.status ?? KycStatus.IN_REVIEW;

    const where = {
      deletedAt: null,
      kycStatus: status,
    };

    const [total, rows] = await Promise.all([
      this.prisma.organization.count({ where }),
      this.prisma.organization.findMany({
        where,
        orderBy: { kycSubmittedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          members: {
            where: { role: 'OWNER' },
            take: 1,
            include: {
              user: { include: { profile: true } },
            },
          },
        },
      }),
    ]);

    return {
      data: await Promise.all(
        rows.map(async (org) => {
        const owner = org.members[0]?.user;
        return {
          organizationId: org.id,
          organizationName: org.name,
          cnpj: org.cnpj,
          email: org.email,
          phone: org.phone,
          site: org.site,
          description: org.description,
          logoUrl: org.logoUrl,
          kycStatus: org.kycStatus,
          kycSubmittedAt: org.kycSubmittedAt?.toISOString() ?? null,
          kycRejectionReason: org.kycRejectionReason,
          kycRejectedDocuments: parseKycRejectedDocuments(
            org.kycRejectedDocuments,
          ).map(({ type, reason }) => ({ type, reason })),
          kycDocumentUrls: toKycDocumentUrls(org.kycDocumentUrls),
          kycDocuments: this.withViewerUrls(
            org.id,
            parseKycDocuments(org.kycDocumentUrls),
          ),
          ownerName: owner?.profile?.name ?? '',
          ownerEmail: owner?.email ?? org.email,
          ownerPhone: owner?.phone ?? null,
          ownerUserId: owner?.id ?? null,
        };
        }),
      ),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  /**
   * O bucket e privado e o storage nao tem rota publica, entao a url guardada
   * no banco nao abre no navegador. Troca cada uma pelo endpoint autenticado
   * que faz o streaming do arquivo — quem controla o acesso e o guard de
   * admin, nao o segredo da url. Documento fora do storage configurado
   * (ex.: os `local://` legados) fica com url null e a tela mostra o item
   * como indisponivel.
   */
  private withViewerUrls<T extends { url: string | null }>(
    organizationId: string,
    docs: T[],
  ): T[] {
    return docs.map((doc, index) =>
      doc.url && this.media.extractKey(doc.url)
        ? {
            ...doc,
            url: `/admin/kyc/${organizationId}/documents/${index}`,
          }
        : { ...doc, url: null },
    );
  }

  /**
   * Resolve o documento pelo indice que a listagem expos e devolve o stream.
   */
  async openKycDocument(organizationId: string, index: number) {
    const org = await this.prisma.organization.findFirst({
      where: { id: organizationId, deletedAt: null },
      select: { kycDocumentUrls: true },
    });
    if (!org) throw new NotFoundException('Organizacao nao encontrada');

    const doc = parseKycDocuments(org.kycDocumentUrls)[index];
    if (!doc?.url) throw new NotFoundException('Documento nao encontrado');

    const object = await this.media.getObject(doc.url);
    if (!object) throw new NotFoundException('Arquivo indisponivel no storage');

    return { ...object, fileName: doc.fileName };
  }

  async approveKyc(
    organizationId: string,
    actor?: AuthenticatedUser,
    ip?: string | null,
    platformFeePercent?: number,
  ) {
    const org = await this.prisma.organization.findFirst({
      where: { id: organizationId, deletedAt: null },
    });

    if (!org) {
      throw new NotFoundException('Organização não encontrada');
    }

    if (org.kycStatus !== KycStatus.IN_REVIEW) {
      throw new BadRequestException('Organização não está em análise');
    }

    const fee =
      platformFeePercent !== undefined && platformFeePercent !== null
        ? platformFeePercent
        : undefined;

    const updated = await this.prisma.organization.update({
      where: { id: organizationId },
      data: {
        kycStatus: KycStatus.APPROVED,
        kycRejectionReason: null,
        kycRejectedDocuments: Prisma.DbNull,
        verifiedAt: new Date(),
        ...(fee !== undefined ? { platformFeePercent: fee } : {}),
      },
    });

    await this.notifyKyc(organizationId, 'kyc-approved');

    this.systemLogs.record({
      level: SystemLogLevel.INFO,
      category: 'audit',
      action: 'KYC_APPROVE',
      message: `KYC aprovado: ${org.name}`,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      ip: ip ?? null,
      resource: 'Organization',
      resourceId: organizationId,
      metadata: {
        organizationName: org.name,
        platformFeePercent: fee ?? Number(updated.platformFeePercent),
      },
    });

    return {
      organizationId: updated.id,
      kycStatus: updated.kycStatus,
      verifiedAt: updated.verifiedAt?.toISOString() ?? null,
      kycRejectionReason: null,
      kycRejectedDocuments: [],
      platformFeePercent: Number(updated.platformFeePercent),
    };
  }

  async rejectKyc(
    organizationId: string,
    dto: RejectKycDto,
    actor?: AuthenticatedUser,
    ip?: string | null,
  ) {
    const org = await this.prisma.organization.findFirst({
      where: { id: organizationId, deletedAt: null },
    });

    if (!org) {
      throw new NotFoundException('Organização não encontrada');
    }

    if (org.kycStatus !== KycStatus.IN_REVIEW) {
      throw new BadRequestException('Organização não está em análise');
    }

    const observation = dto.reason?.trim() || null;
    const rejectedDocuments = (dto.rejectedDocuments ?? [])
      .map((item) => ({
        type: item.type.trim(),
        reason: item.reason.trim(),
        label: kycDocLabel(item.type.trim()),
      }))
      .filter((item) => item.type && item.reason.length >= 5);

    if (
      (!observation || observation.length < 5) &&
      rejectedDocuments.length === 0
    ) {
      throw new BadRequestException(
        'Informe uma observação geral ou reprove ao menos um documento com motivo',
      );
    }

    const storedRejected = rejectedDocuments.map(({ type, reason }) => ({
      type,
      reason,
    }));

    const updated = await this.prisma.organization.update({
      where: { id: organizationId },
      data: {
        kycStatus: KycStatus.REJECTED,
        kycRejectionReason: observation,
        kycRejectedDocuments:
          storedRejected.length > 0 ? storedRejected : Prisma.DbNull,
        verifiedAt: null,
      },
    });

    const motivo = buildKycRejectionMotivo(observation, rejectedDocuments);
    await this.notifyKyc(organizationId, 'kyc-rejected', motivo);

    this.systemLogs.record({
      level: SystemLogLevel.INFO,
      category: 'audit',
      action: 'KYC_REJECT',
      message: `KYC reprovado: ${org.name}`,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      ip: ip ?? null,
      resource: 'Organization',
      resourceId: organizationId,
      metadata: {
        organizationName: org.name,
        reason: observation,
        rejectedDocuments: storedRejected,
      },
    });

    return {
      organizationId: updated.id,
      kycStatus: updated.kycStatus,
      verifiedAt: null,
      kycRejectionReason: updated.kycRejectionReason,
      kycRejectedDocuments: storedRejected,
    };
  }

  async registerAdmin(
    dto: RegisterAdminDto,
    actor?: AuthenticatedUser,
    ip?: string | null,
  ) {
    const email = dto.email.toLowerCase().trim();
    const settings = await this.prisma.platformSettings.findUnique({
      where: { id: 'default' },
    });

    if (settings?.adminEmailDomainOnly) {
      const domain = settings.adminEmailDomain.toLowerCase().replace(/^@/, '');
      if (!email.endsWith(`@${domain}`)) {
        throw new BadRequestException(
          `Admins só podem usar e-mail @${domain}`,
        );
      }
    }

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
        role: Role.ADMIN,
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
      },
      include: { profile: true },
    });

    this.systemLogs.record({
      level: SystemLogLevel.INFO,
      category: 'audit',
      action: 'ADMIN_CREATE',
      message: `Admin cadastrado: ${user.email}`,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      ip: ip ?? null,
      resource: 'User',
      resourceId: user.id,
      metadata: { name: user.profile?.name ?? dto.name.trim() },
    });

    return {
      id: user.id,
      name: user.profile?.name ?? '',
      email: user.email,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
    };
  }

  async listAdmins(query: { page?: number; limit?: number }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = { role: Role.ADMIN, deletedAt: null };

    const [total, users] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        include: { profile: true },
        orderBy: { createdAt: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: users.map((user) => ({
        id: user.id,
        name: user.profile?.name ?? '',
        email: user.email,
        role: user.role,
        createdAt: user.createdAt.toISOString(),
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  private async notifyKyc(
    organizationId: string,
    templateKey: 'kyc-approved' | 'kyc-rejected',
    motivo?: string,
  ) {
    const org = await this.prisma.organization.findFirst({
      where: { id: organizationId },
      include: {
        members: {
          where: { role: 'OWNER' },
          take: 1,
          include: { user: { include: { profile: true } } },
        },
      },
    });

    if (!org) return;

    const owner = org.members[0]?.user;
    const to = owner?.email ?? org.email;
    const nome = owner?.profile?.name ?? 'produtor';

    try {
      await this.emailService.sendByKey({
        key: templateKey,
        to,
        variables: {
          nome,
          organizacao: org.name,
          motivo: motivo ?? '',
          taxa: '8%',
          link:
            templateKey === 'kyc-approved'
              ? 'http://localhost:3001/produtor/dashboard'
              : 'http://localhost:3001/produtor/verificacao',
        },
      });
    } catch (error) {
      this.logger.warn(
        `Falha ao enviar ${templateKey} para ${to}: ${
          error instanceof Error ? error.message : 'erro'
        }`,
      );
    }
  }

  private async generateUniqueUsername(name: string) {
    const base = name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 20);

    const prefix = base || 'admin';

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

    return `admin.${createHash('sha1').update(randomBytes(8)).digest('hex').slice(0, 8)}`;
  }
}
