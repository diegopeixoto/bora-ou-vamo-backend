import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ContentDocumentDto, HelpResponseDto } from './dto/content.dto';
import { ContentService } from './content.service';

@ApiTags('content')
@Controller('content')
export class ContentController {
  constructor(private readonly contentService: ContentService) {}

  @Get('help')
  @ApiOperation({ summary: 'FAQ / help center' })
  @ApiOkResponse({ type: HelpResponseDto })
  help() {
    return this.contentService.notImplemented('help');
  }

  @Get('terms')
  @ApiOperation({ summary: 'Termos de uso' })
  @ApiOkResponse({ type: ContentDocumentDto })
  terms() {
    return this.contentService.notImplemented('terms');
  }

  @Get('privacy')
  @ApiOperation({ summary: 'Política de privacidade' })
  @ApiOkResponse({ type: ContentDocumentDto })
  privacy() {
    return this.contentService.notImplemented('privacy');
  }
}
