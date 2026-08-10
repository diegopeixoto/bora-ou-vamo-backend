import { Body, Controller, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import {
  ConfirmUploadDto,
  ConfirmUploadResponseDto,
  CreateUploadUrlDto,
  UploadUrlResponseDto,
} from './dto/media.dto';
import { MediaService } from './media.service';

@ApiTags('media')
@Auth()
@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('upload-url')
  @ApiOperation({ summary: 'Presigned URL para upload' })
  @ApiCreatedResponse({ type: UploadUrlResponseDto })
  uploadUrl(@Body() _dto: CreateUploadUrlDto) {
    return this.mediaService.notImplemented('uploadUrl');
  }

  @Post('confirm')
  @ApiOperation({ summary: 'Confirmar upload e persistir URL' })
  @ApiOkResponse({ type: ConfirmUploadResponseDto })
  confirm(@Body() _dto: ConfirmUploadDto) {
    return this.mediaService.notImplemented('confirm');
  }
}
