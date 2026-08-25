import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resend } from 'resend';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  DEFAULT_EMAIL_TEMPLATES,
  PREVIEW_SAMPLE_VARS,
} from './email-defaults';
import {
  EMAIL_HEADER_MARKER,
  EMAIL_HEADER_PROJECT,
  EMAIL_HEADER_TEMPLATE,
  EMAIL_PROJECT_ID,
  buildEmailMarker,
} from './email.constants';
import {
  EMAIL_LOGO_CID,
  applyTemplateVars,
  wrapEmailLayout,
} from './email-layout';
import type {
  EmailPreviewResponseDto,
  EmailTemplateDto,
  UpdateEmailTemplateDto,
} from './dto/email-template.dto';

@Injectable()
export class EmailService implements OnModuleInit {
  private readonly logger = new Logger(EmailService.name);
  private resend: Resend | null = null;
  private logoPng: Buffer | null = null;
  private logoDataUri: string | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  async onModuleInit() {
    this.loadLogoAsset();
    await this.ensureDefaultTemplates();
    const apiKey = this.configService.get<string>('RESEND_API_KEY', '');
    if (apiKey) {
      this.resend = new Resend(apiKey);
    } else {
      this.logger.warn('RESEND_API_KEY vazia — envio de e-mail desabilitado');
    }
  }

  private loadLogoAsset() {
    try {
      const logoPath = join(__dirname, 'assets', 'logo-mark.png');
      this.logoPng = readFileSync(logoPath);
      this.logoDataUri = `data:image/png;base64,${this.logoPng.toString('base64')}`;
    } catch (error) {
      this.logger.warn(
        `Logo de e-mail não carregada: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async ensureDefaultTemplates() {
    for (const tpl of DEFAULT_EMAIL_TEMPLATES) {
      await this.prisma.emailTemplate.upsert({
        where: { key: tpl.key },
        create: {
          key: tpl.key,
          name: tpl.name,
          description: tpl.description,
          subject: tpl.subject,
          bodyHtml: tpl.bodyHtml,
          variables: tpl.variables,
          active: true,
        },
        update: {
          name: tpl.name,
          description: tpl.description,
          subject: tpl.subject,
          bodyHtml: tpl.bodyHtml,
          variables: tpl.variables,
        },
      });
    }
  }

  async listTemplates(query: { page?: number; limit?: number }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const [total, rows] = await Promise.all([
      this.prisma.emailTemplate.count(),
      this.prisma.emailTemplate.findMany({
        orderBy: { name: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((row) => this.toDto(row)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async getByKey(key: string): Promise<EmailTemplateDto> {
    const row = await this.prisma.emailTemplate.findUnique({ where: { key } });
    if (!row) {
      throw new NotFoundException(`Template de e-mail não encontrado: ${key}`);
    }
    return this.toDto(row);
  }

  async updateTemplate(
    key: string,
    dto: UpdateEmailTemplateDto,
  ): Promise<EmailTemplateDto> {
    await this.getByKey(key);
    const row = await this.prisma.emailTemplate.update({
      where: { key },
      data: {
        name: dto.name,
        description: dto.description,
        subject: dto.subject,
        bodyHtml: dto.bodyHtml,
        active: dto.active,
      },
    });
    return this.toDto(row);
  }

  async resetTemplate(key: string): Promise<EmailTemplateDto> {
    const def = DEFAULT_EMAIL_TEMPLATES.find((t) => t.key === key);
    if (!def) {
      throw new NotFoundException(`Template padrão inexistente: ${key}`);
    }
    const row = await this.prisma.emailTemplate.upsert({
      where: { key },
      create: {
        key: def.key,
        name: def.name,
        description: def.description,
        subject: def.subject,
        bodyHtml: def.bodyHtml,
        variables: def.variables,
        active: true,
      },
      update: {
        name: def.name,
        description: def.description,
        subject: def.subject,
        bodyHtml: def.bodyHtml,
        variables: def.variables,
        active: true,
      },
    });
    return this.toDto(row);
  }

  preview(
    key: string,
    options?: {
      variables?: Record<string, string>;
      subject?: string;
      bodyHtml?: string;
    },
  ): Promise<EmailPreviewResponseDto> {
    return this.buildPreview(key, options);
  }

  async sendByKey(params: {
    key: string;
    to: string;
    variables?: Record<string, string>;
    subjectOverride?: string;
    bodyHtmlOverride?: string;
  }): Promise<{ id: string | null; marker: string }> {
    const rendered = await this.buildPreview(params.key, {
      variables: params.variables,
      subject: params.subjectOverride,
      bodyHtml: params.bodyHtmlOverride,
    });

    const html =
      this.logoDataUri && rendered.html.includes(this.logoDataUri)
        ? rendered.html.replaceAll(this.logoDataUri, `cid:${EMAIL_LOGO_CID}`)
        : rendered.html;

    return this.sendRaw({
      to: params.to,
      subject: rendered.subject,
      html,
      templateKey: params.key,
    });
  }

  async sendTest(
    key: string,
    to: string,
    options?: {
      variables?: Record<string, string>;
      subject?: string;
      bodyHtml?: string;
    },
  ): Promise<{ id: string | null; marker: string }> {
    return this.sendByKey({
      key,
      to,
      variables: options?.variables,
      subjectOverride: options?.subject,
      bodyHtmlOverride: options?.bodyHtml,
    });
  }

  async sendRaw(params: {
    to: string;
    subject: string;
    html: string;
    templateKey: string;
  }): Promise<{ id: string | null; marker: string }> {
    const marker = buildEmailMarker(params.templateKey);
    const from = this.configService.get<string>(
      'RESEND_FROM_EMAIL',
      'Bora ou Vamo <noreply@updates.aquarela.email>',
    );

    if (!this.resend) {
      this.logger.warn(
        `E-mail não enviado (Resend off) → ${params.to} [${marker}]`,
      );
      throw new ServiceUnavailableException(
        'Envio de e-mail indisponível: configure RESEND_API_KEY',
      );
    }

    const result = await this.resend.emails.send({
      from,
      to: params.to,
      subject: params.subject,
      html: params.html,
      attachments: this.logoPng
        ? [
            {
              filename: 'logo-mark.png',
              content: this.logoPng,
              contentId: EMAIL_LOGO_CID,
            },
          ]
        : undefined,
      headers: {
        [EMAIL_HEADER_PROJECT]: EMAIL_PROJECT_ID,
        [EMAIL_HEADER_TEMPLATE]: params.templateKey,
        [EMAIL_HEADER_MARKER]: marker,
      },
      tags: [
        { name: 'project', value: EMAIL_PROJECT_ID },
        { name: 'template', value: params.templateKey },
        { name: 'marker', value: marker.replaceAll(':', '-') },
      ],
    });

    if (result.error) {
      this.logger.error(`Resend error [${marker}]: ${result.error.message}`);
      throw new ServiceUnavailableException(
        `Falha ao enviar e-mail: ${result.error.message}`,
      );
    }

    this.logger.log(`E-mail enviado → ${params.to} [${marker}] id=${result.data?.id}`);
    return { id: result.data?.id ?? null, marker };
  }

  private async buildPreview(
    key: string,
    options?: {
      variables?: Record<string, string>;
      subject?: string;
      bodyHtml?: string;
    },
  ): Promise<EmailPreviewResponseDto> {
    const tpl = await this.prisma.emailTemplate.findUnique({ where: { key } });
    if (!tpl) {
      throw new NotFoundException(`Template de e-mail não encontrado: ${key}`);
    }

    const vars = {
      ...PREVIEW_SAMPLE_VARS,
      ...options?.variables,
    };
    const subjectSrc = options?.subject ?? tpl.subject;
    const bodySrc = options?.bodyHtml ?? tpl.bodyHtml;
    const subject = applyTemplateVars(subjectSrc, vars);
    const bodyHtml = applyTemplateVars(bodySrc, vars, {
      rawKeys: ['mensagem', 'mensagemOrganizacao'],
    });
    const html = wrapEmailLayout({
      templateKey: key,
      preheader: subject,
      title: subject,
      bodyHtml,
      logoSrc: this.logoDataUri ?? `cid:${EMAIL_LOGO_CID}`,
    });

    return {
      subject,
      html,
      marker: buildEmailMarker(key),
    };
  }

  private toDto(row: {
    id: string;
    key: string;
    name: string;
    description: string | null;
    subject: string;
    bodyHtml: string;
    variables: Prisma.JsonValue;
    active: boolean;
    updatedAt: Date;
  }): EmailTemplateDto {
    return {
      id: row.id,
      key: row.key,
      name: row.name,
      description: row.description,
      subject: row.subject,
      bodyHtml: row.bodyHtml,
      variables: Array.isArray(row.variables)
        ? (row.variables as string[])
        : [],
      active: row.active,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
