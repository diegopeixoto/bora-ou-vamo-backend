import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { RankingResponseDto } from './dto/community.dto';
import { CommunityService } from './community.service';

@ApiTags('ranking')
@Auth()
@Controller('ranking')
export class RankingController {
  constructor(private readonly communityService: CommunityService) {}

  @Get()
  @ApiOperation({ summary: 'Ranking global ou por clube' })
  @ApiOkResponse({ type: RankingResponseDto })
  findAll(@Query() _query: PaginationQueryDto) {
    return this.communityService.notImplemented('ranking.findAll');
  }
}
