import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import {
  CreateFeedPostDto,
  FeedListResponseDto,
  FeedPostDto,
} from './dto/community.dto';
import { CommunityService } from './community.service';

@ApiTags('feed')
@Auth()
@Controller('feed')
export class FeedController {
  constructor(private readonly communityService: CommunityService) {}

  @Get()
  @ApiOperation({ summary: 'Feed paginado' })
  @ApiOkResponse({ type: FeedListResponseDto })
  findAll(@Query() _query: PaginationQueryDto) {
    return this.communityService.notImplemented('feed.findAll');
  }

  @Post()
  @ApiOperation({ summary: 'Criar post' })
  @ApiCreatedResponse({ type: FeedPostDto })
  create(@Body() _dto: CreateFeedPostDto) {
    return this.communityService.notImplemented('feed.create');
  }
}
