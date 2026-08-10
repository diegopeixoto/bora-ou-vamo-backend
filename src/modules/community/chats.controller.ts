import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ChatsListResponseDto } from './dto/community.dto';
import { CommunityService } from './community.service';

@ApiTags('chats')
@Auth()
@Controller('chats')
export class ChatsController {
  constructor(private readonly communityService: CommunityService) {}

  @Get()
  @ApiOperation({ summary: 'Threads do usuário' })
  @ApiOkResponse({ type: ChatsListResponseDto })
  findAll(@Query() _query: PaginationQueryDto) {
    return this.communityService.notImplemented('chats.findAll');
  }
}
