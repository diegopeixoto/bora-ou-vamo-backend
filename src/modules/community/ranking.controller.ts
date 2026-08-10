import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { AuthenticatedUser } from '../auth/types/auth.types';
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
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PaginationQueryDto,
  ) {
    return this.communityService.findRanking(user, query);
  }
}
