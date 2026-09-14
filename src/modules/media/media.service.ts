import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const UPLOAD_PURPOSES = [
  'avatar',
  'event_cover',
  'feed',
  'kyc',
  'generic',
] as const;

export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Allowlist por proposito. KYC aceita PDF porque comprovante de endereco
 * costuma vir do internet banking nesse formato; avatar e capa nao aceitam,
 * ja que sao renderizados em <img>.
 */
const ALLOWED_MIMES: Record<UploadPurpose, string[]> = {
  avatar: IMAGE_MIMES,
  event_cover: IMAGE_MIMES,
  feed: IMAGE_MIMES,
  kyc: [...IMAGE_MIMES, 'application/pdf'],
  generic: [...IMAGE_MIMES, 'application/pdf'],
};

const MAX_BYTES: Record<UploadPurpose, number> = {
  avatar: 5 * 1024 * 1024,
  event_cover: 10 * 1024 * 1024,
  feed: 10 * 1024 * 1024,
  kyc: 10 * 1024 * 1024,
  generic: 10 * 1024 * 1024,
};

const EXTENSION_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

/** Janela do link assinado de leitura, usado na revisao de KYC. */
const DOWNLOAD_URL_TTL_SECONDS = 300;

export type UploadedFile = {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
};

export type UploadResult = {
  key: string;
  url: string;
  fileName: string;
  contentType: string;
  size: number;
};

export function isUploadPurpose(value: unknown): value is UploadPurpose {
  return (
    typeof value === 'string' &&
    (UPLOAD_PURPOSES as readonly string[]).includes(value)
  );
}

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);
  private readonly bucket: string;
  private readonly publicBaseUrl: string;
  private readonly client: S3Client | null;
  /**
   * Client separado so para assinar leitura. O SigV4 assina o host, entao a
   * assinatura precisa ser calculada contra o endpoint publico — assinar com
   * o endpoint interno geraria um link que so funciona dentro da rede docker.
   */
  private readonly signingClient: S3Client | null;

  constructor(private readonly config: ConfigService) {
    this.bucket = this.config.get<string>('S3_BUCKET', '');
    this.publicBaseUrl = this.config
      .get<string>('S3_PUBLIC_URL', '')
      .replace(/\/+$/, '');

    const endpoint = this.config.get<string>('S3_ENDPOINT', '');
    const accessKeyId = this.config.get<string>('S3_ACCESS_KEY', '');
    const secretAccessKey = this.config.get<string>('S3_SECRET_KEY', '');

    if (!endpoint || !accessKeyId || !secretAccessKey || !this.bucket) {
      this.logger.warn(
        'Storage nao configurado (S3_ENDPOINT/S3_ACCESS_KEY/S3_SECRET_KEY/S3_BUCKET) - uploads desabilitados',
      );
      this.client = null;
      this.signingClient = null;
      return;
    }

    const region = this.config.get<string>('S3_REGION', 'us-east-1');
    // MinIO exige path-style; R2 e S3 usam virtual-host. Fica em env para
    // que trocar de provider nao exija mudanca de codigo.
    const forcePathStyle = this.config.get<boolean>('S3_FORCE_PATH_STYLE', true);
    const credentials = { accessKeyId, secretAccessKey };

    this.client = new S3Client({
      endpoint,
      region,
      forcePathStyle,
      credentials,
    });

    const publicEndpoint = this.publicEndpointFor(this.publicBaseUrl);
    this.signingClient =
      publicEndpoint && publicEndpoint !== endpoint
        ? new S3Client({
            endpoint: publicEndpoint,
            region,
            forcePathStyle,
            credentials,
          })
        : this.client;
  }

  /**
   * Deriva o endpoint publico a partir da S3_PUBLIC_URL. Assume o formato
   * path-style `<origin>/<bucket>`, que e o do MinIO. Se a url publica nao
   * terminar no nome do bucket (caso de dominio custom no R2), devolve null e
   * a assinatura cai de volta no client interno.
   */
  private publicEndpointFor(publicBaseUrl: string): string | null {
    if (!publicBaseUrl) return null;
    try {
      const parsed = new URL(publicBaseUrl);
      const path = parsed.pathname.replace(/^\/+|\/+$/g, '');
      return path === this.bucket ? parsed.origin : null;
    } catch {
      return null;
    }
  }

  async upload(
    file: UploadedFile | undefined,
    purpose: UploadPurpose,
    ownerId: string,
  ): Promise<UploadResult> {
    if (!file || !file.buffer?.length) {
      throw new BadRequestException('Arquivo e obrigatorio');
    }

    const allowed = ALLOWED_MIMES[purpose];
    if (!allowed.includes(file.mimetype)) {
      throw new UnsupportedMediaTypeException(
        `Tipo de arquivo nao aceito para ${purpose}: ${file.mimetype}. Aceitos: ${allowed.join(', ')}`,
      );
    }

    const limit = MAX_BYTES[purpose];
    if (file.size > limit) {
      throw new PayloadTooLargeException(
        `Arquivo excede o limite de ${Math.floor(limit / (1024 * 1024))} MB`,
      );
    }

    const client = this.requireClient();
    const key = this.buildKey(purpose, ownerId, file);

    try {
      await client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: file.buffer,
          ContentType: file.mimetype,
          ContentLength: file.size,
        }),
      );
    } catch (error) {
      this.logger.error(
        `Falha ao gravar ${key} no storage`,
        error instanceof Error ? error.stack : String(error),
      );
      throw new InternalServerErrorException('Falha ao gravar o arquivo');
    }

    return {
      key,
      url: `${this.publicBaseUrl}/${key}`,
      fileName: file.originalname,
      contentType: file.mimetype,
      size: file.size,
    };
  }

  private static readonly PUBLIC_READ_PURPOSES: UploadPurpose[] = [
    'avatar',
    'event_cover',
    'feed',
  ];

  async getPublicObject(
    purpose: string,
    ownerId: string,
    filename: string,
  ): Promise<{
    body: NodeJS.ReadableStream;
    contentType: string;
    contentLength?: number;
  } | null> {
    if (
      !isUploadPurpose(purpose) ||
      !MediaService.PUBLIC_READ_PURPOSES.includes(purpose)
    ) {
      return null;
    }
    if (!/^[0-9a-fA-F-]{36}$/.test(ownerId)) return null;
    if (!/^[0-9a-fA-F-]{36}\.(jpg|jpeg|png|webp)$/i.test(filename)) {
      return null;
    }
    return this.getObject(`${this.publicBaseUrl}/${purpose}/${ownerId}/${filename}`);
  }

  /**
   * Le o objeto para streaming autenticado. Usado pela revisao de KYC: o
   * bucket e privado e o MinIO nao tem rota publica, entao quem controla o
   * acesso ao documento e o guard do endpoint, nao o segredo de uma url.
   */
  async getObject(storedUrl: string): Promise<{
    body: NodeJS.ReadableStream;
    contentType: string;
    contentLength?: number;
  } | null> {
    const key = this.extractKey(storedUrl);
    if (!key || !this.client) return null;

    try {
      const res = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      if (!res.Body) return null;
      return {
        body: res.Body as unknown as NodeJS.ReadableStream,
        contentType: res.ContentType ?? 'application/octet-stream',
        contentLength: res.ContentLength,
      };
    } catch (error) {
      this.logger.error(
        `Falha ao ler ${key} do storage`,
        error instanceof Error ? error.stack : String(error),
      );
      return null;
    }
  }

  /**
   * Link temporario de leitura. O bucket e privado - documentos de KYC nao
   * podem ser acessiveis por quem tiver a URL, entao a revisao do admin
   * recebe um link assinado de curta duracao em vez da URL crua.
   */
  async createDownloadUrl(storedUrl: string): Promise<string | null> {
    const key = this.extractKey(storedUrl);
    if (!key || !this.signingClient) return null;

    try {
      return await getSignedUrl(
        this.signingClient,
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
        { expiresIn: DOWNLOAD_URL_TTL_SECONDS },
      );
    } catch (error) {
      this.logger.error(
        `Falha ao assinar leitura de ${key}`,
        error instanceof Error ? error.stack : String(error),
      );
      return null;
    }
  }

  /**
   * Converte a URL publica guardada no banco de volta para a chave do objeto.
   * Retorna null para qualquer URL fora do storage configurado - inclusive as
   * `local://` que o app gravava antes do upload existir.
   */
  extractKey(storedUrl: string | null | undefined): string | null {
    if (!storedUrl || !this.publicBaseUrl) return null;
    const prefix = `${this.publicBaseUrl}/`;
    if (!storedUrl.startsWith(prefix)) return null;
    const key = storedUrl.slice(prefix.length).split('?')[0];
    return key || null;
  }

  private buildKey(
    purpose: UploadPurpose,
    ownerId: string,
    file: UploadedFile,
  ): string {
    const fromMime = EXTENSION_BY_MIME[file.mimetype];
    const fromName = extname(file.originalname).toLowerCase();
    const ext = fromMime ?? (/^\.[a-z0-9]{1,5}$/.test(fromName) ? fromName : '');
    // Nome original nunca entra na chave: evita path traversal e nao vaza
    // dado pessoal (documentos de KYC costumam vir com CPF no nome).
    return `${purpose}/${ownerId}/${randomUUID()}${ext}`;
  }

  private requireClient(): S3Client {
    if (!this.client) {
      throw new InternalServerErrorException(
        'Storage nao configurado nesta instancia',
      );
    }
    return this.client;
  }
}
