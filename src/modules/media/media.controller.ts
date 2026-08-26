import {
  Body,
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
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
@Auth()
@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('upload')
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
