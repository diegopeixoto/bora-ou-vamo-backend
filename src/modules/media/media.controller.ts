import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { UploadFileDto, UploadFileResponseDto } from './dto/media.dto';
import {
  MediaService,
  UPLOAD_PURPOSES,
  type UploadedFile as StoredFile,
  type UploadPurpose,
} from './media.service';

/** Guarda em memoria: o limite por proposito no service e sempre <= 10 MB. */
const MEMORY_LIMIT_BYTES = 10 * 1024 * 1024;

@ApiTags('media')
@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Get('file/:purpose/:ownerId/:filename')
  @SkipThrottle()
  @ApiOperation({
    summary: 'Ler arquivo público do storage (capa, avatar, feed)',
  })
  async readPublicFile(
    @Param('purpose') purpose: string,
    @Param('ownerId') ownerId: string,
    @Param('filename') filename: string,
    @Res() res: Response,
  ) {
    const object = await this.mediaService.getPublicObject(
      purpose,
      ownerId,
      filename,
    );
    if (!object) {
      res.status(404).json({ message: 'Arquivo não encontrado' });
      return;
    }

    res.setHeader('Content-Type', object.contentType);
    if (object.contentLength != null) {
      res.setHeader('Content-Length', String(object.contentLength));
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    object.body.pipe(res);
  }

  @Post('upload')
  @Auth()
  @ApiOperation({ summary: 'Enviar arquivo para o storage da plataforma' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'purpose'],
      properties: {
        file: { type: 'string', format: 'binary' },
        purpose: { type: 'string', enum: [...UPLOAD_PURPOSES] },
      },
    },
  })
  @ApiCreatedResponse({ type: UploadFileResponseDto })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MEMORY_LIMIT_BYTES } }),
  )
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: StoredFile | undefined,
    @Body() dto: UploadFileDto,
  ) {
    return this.mediaService.upload(
      file,
      dto.purpose as UploadPurpose,
      user.id,
    );
  }
}
