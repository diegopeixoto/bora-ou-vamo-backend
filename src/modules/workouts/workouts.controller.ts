import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  StartWorkoutSessionDto,
  WeekWorkoutsQueryDto,
  WeekWorkoutsResponseDto,
  WorkoutDto,
  WorkoutHistoryResponseDto,
  WorkoutListResponseDto,
  WorkoutSessionDto,
  WorkoutSummaryDto,
} from './dto/workouts.dto';
import { WorkoutsService } from './workouts.service';

@ApiTags('workouts')
@Auth()
@Controller('workouts')
export class WorkoutsController {
  constructor(private readonly workoutsService: WorkoutsService) {}

  @Get()
  @ApiOperation({ summary: 'Biblioteca de treinos' })
  @ApiOkResponse({ type: WorkoutListResponseDto })
  findAll(@Query() query: PaginationQueryDto) {
    return this.workoutsService.findAll(query);
  }

  @Get('week')
  @ApiOperation({ summary: 'Plano da semana' })
  @ApiOkResponse({ type: WeekWorkoutsResponseDto })
  week(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: WeekWorkoutsQueryDto,
  ) {
    return this.workoutsService.week(user, query);
  }

  @Get('history')
  @ApiOperation({ summary: 'Histórico de sessões' })
  @ApiOkResponse({ type: WorkoutHistoryResponseDto })
  history(@CurrentUser() user: AuthenticatedUser) {
    return this.workoutsService.history(user);
  }

  @Get('sessions/active')
  @ApiOperation({ summary: 'Sessão ativa (se houver)' })
  @ApiOkResponse({ type: WorkoutSessionDto })
  active(@CurrentUser() user: AuthenticatedUser) {
    return this.workoutsService.activeSession(user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalhe do treino' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: WorkoutDto })
  findOne(@Param('id') id: string) {
    return this.workoutsService.findOne(id);
  }

  @Post('sessions')
  @ApiOperation({ summary: 'Iniciar sessão de treino' })
  @ApiCreatedResponse({ type: WorkoutSessionDto })
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: StartWorkoutSessionDto,
  ) {
    return this.workoutsService.startSession(user, dto);
  }

  @Patch('sessions/:id/finish')
  @ApiOperation({ summary: 'Finalizar sessão' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: WorkoutSummaryDto })
  finish(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.workoutsService.finishSession(user, id);
  }
}
