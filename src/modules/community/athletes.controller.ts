import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import {
  AthletesListResponseDto,
  AthletesQueryDto,
} from './dto/community.dto';
import { CommunityService } from './community.service';

@ApiTags('athletes')
@Auth()
@Controller('athletes')
export class AthletesController {
  constructor(private readonly communityService: CommunityService) {}

  @Get()
  @ApiOperation({
    summary: 'Lista/busca atletas',
    description:
      'Retorna atletas paginados. Use `q` para buscar por nome/username e `city` para filtrar.',
  })
  @ApiOkResponse({
    description: 'Lista paginada de atletas',
    type: AthletesListResponseDto,
  })
  findAll(@Query() _query: AthletesQueryDto) {
    return this.communityService.notImplemented('athletes.findAll');
  }
}
