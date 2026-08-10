import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  SearchQueryDto,
  SearchResponseDto,
  SearchSuggestQueryDto,
  SearchSuggestResponseDto,
} from './dto/search.dto';
import { SearchService } from './search.service';

@ApiTags('search')
@Controller('search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  @ApiOperation({ summary: 'Busca unificada' })
  @ApiOkResponse({ type: SearchResponseDto })
  search(@Query() _query: SearchQueryDto) {
    return this.searchService.notImplemented('search');
  }

  @Get('suggest')
  @ApiOperation({ summary: 'Autocomplete' })
  @ApiOkResponse({ type: SearchSuggestResponseDto })
  suggest(@Query() _query: SearchSuggestQueryDto) {
    return this.searchService.notImplemented('suggest');
  }
}
