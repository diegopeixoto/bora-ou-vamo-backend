import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import {
  WeekWorkoutsQueryDto,
  WeekWorkoutsResponseDto,
  WorkoutListResponseDto,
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
  findAll(@Query() _query: PaginationQueryDto) {
    return this.workoutsService.notImplemented('findAll');
  }

  @Get('week')
  @ApiOperation({ summary: 'Plano da semana' })
  @ApiOkResponse({ type: WeekWorkoutsResponseDto })
  week(@Query() _query: WeekWorkoutsQueryDto) {
    return this.workoutsService.notImplemented('week');
  }
}
