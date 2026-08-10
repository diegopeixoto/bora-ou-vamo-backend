import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  AthleteCardDto,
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
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: AthletesQueryDto,
  ) {
    return this.communityService.findAthletes(user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Perfil público de atleta' })
  @ApiOkResponse({ type: AthleteCardDto })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.communityService.findAthleteById(user, id);
  }
}
