import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { SystemLogLevel } from '@prisma/client';
import { Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { SystemLogsService } from '../../modules/system-logs/system-logs.service';
import { extractClientIp } from '../utils/client-ip';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(private readonly systemLogs: SystemLogsService) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<
      Request & {
        requestId?: string;
        user?: { id?: string; email?: string };
      }
    >();

    const requestId = request.requestId ?? randomUUID();
    const clientIp = extractClientIp(request);
    const isHttpException = exception instanceof HttpException;
    const status = isHttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;

    const exceptionResponse = isHttpException
      ? exception.getResponse()
      : null;

    let message: string | string[] = 'Internal server error';
    let error = 'Internal Server Error';
    let code = 'INTERNAL_ERROR';

    if (typeof exceptionResponse === 'string') {
      message = exceptionResponse;
      error = HttpStatus[status] ?? error;
    }

    if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
      const payload = exceptionResponse as Record<string, unknown>;
      message = (payload.message as string | string[]) ?? message;
      error = (payload.error as string) ?? error;
      code =
        (payload.code as string) ??
        (status === HttpStatus.BAD_REQUEST
          ? 'VALIDATION_ERROR'
          : HttpStatus[status] ?? code);
    }

    const messageText =
      typeof message === 'string' ? message : message.join('; ');
    const logLine = `${request.method} ${request.url} ${status} [${requestId}] ${messageText}`;

    if (status >= 500) {
      this.logger.error(
        logLine,
        exception instanceof Error ? exception.stack : undefined,
      );
    } else if (status >= 400) {
      this.logger.warn(logLine);
    }

    if (status >= 400) {
      this.systemLogs.record({
        level: status >= 500 ? SystemLogLevel.ERROR : SystemLogLevel.WARN,
        category: 'http',
        action: 'HTTP_EXCEPTION',
        message: messageText,
        requestId,
        method: request.method,
        path: request.originalUrl ?? request.url,
        statusCode: status,
        actorUserId: request.user?.id ?? null,
        actorEmail: request.user?.email ?? null,
        ip: clientIp,
        metadata: {
          code,
          error,
          stack:
            status >= 500 && exception instanceof Error
              ? exception.stack?.slice(0, 4000)
              : undefined,
        },
      });
    }

    response.status(status).json({
      statusCode: status,
      error,
      message,
      code,
      requestId,
    });
  }
}
