import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ClubsListResponseDto } from './dto/community.dto';
import { CommunityService } from './community.service';

@ApiTags('clubs')
@Auth()
@Controller('clubs')
export class ClubsController {
  constructor(private readonly communityService: CommunityService) {}

  @Get()
  @ApiOperation({ summary: 'Listar clubes' })
  @ApiOkResponse({ type: ClubsListResponseDto })
  findAll(@Query() _query: PaginationQueryDto) {
    return this.communityService.notImplemented('clubs.findAll');
  }
}
