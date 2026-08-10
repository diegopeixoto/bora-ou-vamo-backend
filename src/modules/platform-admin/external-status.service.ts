import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { SystemLogLevel } from '@prisma/client';
import { HealthService } from '../health/health.service';
import { SystemLogsService } from '../system-logs/system-logs.service';

export type ExternalCheckStatus = 'up' | 'degraded' | 'down' | 'unknown';

export type ExternalServiceCheck = {
  id: string;
  name: string;
  provider: string;
  status: ExternalCheckStatus;
  detail: string;
  latencyMs: number | null;
  checkedAt: string;
  statusPageUrl: string | null;
};

type ProviderKind = 'railway' | 'gitlab' | 'statuspage';

@Injectable()
export class ExternalStatusService {
  private readonly logger = new Logger(ExternalStatusService.name);
  private lastKnown: Record<string, ExternalCheckStatus> = {};

  constructor(
    private readonly configService: ConfigService,
    private readonly healthService: HealthService,
    private readonly systemLogs: SystemLogsService,
  ) {}

  async getSnapshot(): Promise<{
    overall: ExternalCheckStatus;
    checkedAt: string;
    services: ExternalServiceCheck[];
  }> {
    const checkedAt = new Date().toISOString();
    const [apiReady, railway, gitlab] = await Promise.all([
      this.checkApiReady(),
      this.checkExternal({
        id: 'railway',
        name: 'Railway',
        provider: 'railway',
        kind: 'railway',
        url:
          this.configService.get<string>('STATUS_RAILWAY_URL') ??
          'https://api.railwaystatus.com/status',
        statusPageUrl: 'https://status.railway.com',
      }),
      this.checkExternal({
        id: 'gitlab',
        name: 'GitLab',
        provider: 'gitlab',
        kind: 'gitlab',
        url:
          this.configService.get<string>('STATUS_GITLAB_URL') ??
          'https://api.status.io/1.0/status/5b36dc6502d06804c08349f7',
        statusPageUrl: 'https://status.gitlab.com',
      }),
    ]);

    const services = [apiReady, railway, gitlab];
    const overall = this.resolveOverall(services.map((s) => s.status));

    return { overall, checkedAt, services };
  }

  @Cron(CronExpression.EVERY_5_MINUTES)
  async monitorExternalServices(): Promise<void> {
    try {
      const snapshot = await this.getSnapshot();
      for (const service of snapshot.services) {
        const previous = this.lastKnown[service.id];
        this.lastKnown[service.id] = service.status;

        if (service.status === 'up') {
          if (previous && previous !== 'up') {
            this.systemLogs.record({
              level: SystemLogLevel.INFO,
              category: 'monitor',
              action: 'EXTERNAL_RECOVERED',
              message: `${service.name} voltou ao ar: ${service.detail}`,
              resource: service.provider,
              resourceId: service.id,
              metadata: service,
            });
          }
          continue;
        }

        if (previous === service.status) {
          continue;
        }

        this.systemLogs.record({
          level:
            service.status === 'down'
              ? SystemLogLevel.ERROR
              : SystemLogLevel.WARN,
          category: 'monitor',
          action: 'EXTERNAL_DEGRADED',
          message: `${service.name} com problema: ${service.detail}`,
          resource: service.provider,
          resourceId: service.id,
          metadata: service,
        });
      }
    } catch (error) {
      this.logger.error(
        'Falha no monitoramento externo',
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  private async checkApiReady(): Promise<ExternalServiceCheck> {
    const started = Date.now();
    const checkedAt = new Date().toISOString();

    try {
      const ready = await this.healthService.ready();
      const redis = ready.checks.redis;
      const degraded = ready.status !== 'ready' || redis === 'down';

      return {
        id: 'api',
        name: 'API Bora ou Vamo',
        provider: 'internal',
        status: degraded ? 'degraded' : 'up',
        detail: `database=${ready.checks.database}; redis=${redis}`,
        latencyMs: Date.now() - started,
        checkedAt,
        statusPageUrl: null,
      };
    } catch (error) {
      return {
        id: 'api',
        name: 'API Bora ou Vamo',
        provider: 'internal',
        status: 'down',
        detail:
          error instanceof Error ? error.message : 'Falha ao checar readiness',
        latencyMs: Date.now() - started,
        checkedAt,
        statusPageUrl: null,
      };
    }
  }

  private async checkExternal(params: {
    id: string;
    name: string;
    provider: string;
    kind: ProviderKind;
    url: string;
    statusPageUrl: string;
  }): Promise<ExternalServiceCheck> {
    const started = Date.now();
    const checkedAt = new Date().toISOString();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8_000);

    try {
      const response = await fetch(params.url, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'BoraOuVamoMonitor/1.0',
        },
      });
      const latencyMs = Date.now() - started;
      const contentType = response.headers.get('content-type') ?? '';
      const bodyText = await response.text();

      if (!response.ok) {
        return {
          id: params.id,
          name: params.name,
          provider: params.provider,
          status: 'down',
          detail: `Status API HTTP ${response.status}`,
          latencyMs,
          checkedAt,
          statusPageUrl: params.statusPageUrl,
        };
      }

      if (!contentType.includes('json')) {
        return {
          id: params.id,
          name: params.name,
          provider: params.provider,
          status: 'unknown',
          detail: 'Resposta da status API não é JSON',
          latencyMs,
          checkedAt,
          statusPageUrl: params.statusPageUrl,
        };
      }

      const payload = JSON.parse(bodyText) as unknown;
      const parsed = this.parseProviderPayload(params.kind, payload);

      return {
        id: params.id,
        name: params.name,
        provider: params.provider,
        status: parsed.status,
        detail: parsed.detail,
        latencyMs,
        checkedAt,
        statusPageUrl: params.statusPageUrl,
      };
    } catch (error) {
      return {
        id: params.id,
        name: params.name,
        provider: params.provider,
        status: 'down',
        detail:
          error instanceof Error
            ? error.name === 'AbortError'
              ? 'Timeout ao consultar status API'
              : error.message
            : 'Falha ao consultar status API',
        latencyMs: Date.now() - started,
        checkedAt,
        statusPageUrl: params.statusPageUrl,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  private parseProviderPayload(
    kind: ProviderKind,
    payload: unknown,
  ): { status: ExternalCheckStatus; detail: string } {
    if (kind === 'railway') {
      return this.parseRailwayPayload(payload);
    }

    if (kind === 'gitlab') {
      return this.parseGitlabPayload(payload);
    }

    return this.parseStatuspagePayload(payload);
  }

  private parseRailwayPayload(payload: unknown): {
    status: ExternalCheckStatus;
    detail: string;
  } {
    const data = payload as {
      components?: Array<{
        status?: string;
        components?: Array<{ status?: string }>;
      }>;
      incidents?: unknown[];
      maintenances?: unknown[];
    };

    const leafStatuses: string[] = [];
    const walk = (
      nodes?: Array<{ status?: string; components?: Array<{ status?: string }> }>,
    ) => {
      for (const node of nodes ?? []) {
        if (node.components?.length) {
          walk(node.components);
          continue;
        }
        if (node.status) {
          leafStatuses.push(node.status.toUpperCase());
        }
      }
    };
    walk(data.components);

    const hasIncidents = (data.incidents?.length ?? 0) > 0;
    const hasMaintenances = (data.maintenances?.length ?? 0) > 0;
    const worst = this.worstStatus([
      ...leafStatuses.map((status) => this.mapRailwayStatus(status)),
      ...(hasIncidents ? (['down'] as ExternalCheckStatus[]) : []),
      ...(hasMaintenances ? (['degraded'] as ExternalCheckStatus[]) : []),
    ]);

    const operationalCount = leafStatuses.filter((s) => s === 'OPERATIONAL').length;
    const detailParts = [
      `${operationalCount}/${leafStatuses.length || 0} componentes operacionais`,
    ];
    if (hasIncidents) detailParts.push(`${data.incidents?.length} incidente(s)`);
    if (hasMaintenances) {
      detailParts.push(`${data.maintenances?.length} manutenção(ões)`);
    }

    return {
      status: worst,
      detail: detailParts.join(' · ') || 'Sem dados de componentes',
    };
  }

  private parseGitlabPayload(payload: unknown): {
    status: ExternalCheckStatus;
    detail: string;
  } {
    const data = payload as {
      result?: {
        status_overall?: { status?: string; status_code?: number };
      };
    };
    const overall = data.result?.status_overall;
    const label = overall?.status?.trim() || 'Desconhecido';
    const code = overall?.status_code;

    return {
      status: this.mapGitlabStatus(label, code),
      detail: label,
    };
  }

  private parseStatuspagePayload(payload: unknown): {
    status: ExternalCheckStatus;
    detail: string;
  } {
    const data = payload as {
      status?: { indicator?: string; description?: string };
    };
    const indicator = data.status?.indicator ?? 'unknown';
    const description =
      data.status?.description ?? 'Sem descrição no status page';

    return {
      status: this.mapStatuspageIndicator(indicator),
      detail: description,
    };
  }

  private mapRailwayStatus(status: string): ExternalCheckStatus {
    switch (status) {
      case 'OPERATIONAL':
        return 'up';
      case 'DEGRADED_PERFORMANCE':
      case 'PARTIAL_OUTAGE':
      case 'UNDER_MAINTENANCE':
        return 'degraded';
      case 'MAJOR_OUTAGE':
        return 'down';
      default:
        return 'unknown';
    }
  }

  private mapGitlabStatus(
    label: string,
    code?: number,
  ): ExternalCheckStatus {
    const normalized = label.toLowerCase();
    if (code === 100 || normalized === 'operational') return 'up';
    if (
      code === 300 ||
      normalized.includes('degraded') ||
      normalized.includes('partial') ||
      normalized.includes('maintenance')
    ) {
      return 'degraded';
    }
    if (
      code === 400 ||
      code === 500 ||
      normalized.includes('major') ||
      normalized.includes('outage')
    ) {
      return 'down';
    }
    return 'unknown';
  }

  private mapStatuspageIndicator(indicator: string): ExternalCheckStatus {
    switch (indicator) {
      case 'none':
        return 'up';
      case 'minor':
      case 'maintenance':
        return 'degraded';
      case 'major':
      case 'critical':
        return 'down';
      default:
        return 'unknown';
    }
  }

  private worstStatus(statuses: ExternalCheckStatus[]): ExternalCheckStatus {
    if (statuses.length === 0) return 'unknown';
    if (statuses.includes('down')) return 'down';
    if (statuses.includes('degraded')) return 'degraded';
    if (statuses.includes('unknown')) return 'unknown';
    return 'up';
  }

  private resolveOverall(statuses: ExternalCheckStatus[]): ExternalCheckStatus {
    return this.worstStatus(statuses);
  }
}
