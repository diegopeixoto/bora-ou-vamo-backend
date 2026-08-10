import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional, IsUUID } from 'class-validator';
import { PaginationMetaDto } from '../../../common/dto/api-response.dto';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class WorkoutExerciseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  sets!: string;

  @ApiProperty()
  reps!: string;

  @ApiProperty()
  rest!: string;

  @ApiPropertyOptional({ nullable: true })
  tip!: string | null;
}

export class WorkoutDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Intervalado 8x400' })
  title!: string;

  @ApiProperty({ example: 'run' })
  type!: string;

  @ApiProperty({ example: 'Corrida' })
  category!: string;

  @ApiProperty({ example: '2026-08-10T07:00:00.000Z' })
  scheduledAt!: string;

  @ApiPropertyOptional({ example: 45, description: 'Minutos', nullable: true })
  durationMinutes!: number | null;

  @ApiPropertyOptional({ example: 8.5, description: 'Km', nullable: true })
  distanceKm!: number | null;

  @ApiProperty({ example: 420 })
  calories!: number;

  @ApiProperty({ example: 'Intermediário' })
  level!: string;

  @ApiPropertyOptional({ nullable: true })
  description!: string | null;

  @ApiProperty({ example: 'planned', enum: ['planned', 'done', 'skipped', 'library'] })
  status!: string;

  @ApiPropertyOptional({ type: [WorkoutExerciseDto] })
  exercises?: WorkoutExerciseDto[];
}

export class WorkoutListResponseDto {
  @ApiProperty({ type: [WorkoutDto] })
  data!: WorkoutDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class WeekWorkoutsQueryDto {
  @ApiPropertyOptional({
    example: '2026-08-10',
    description: 'Qualquer dia da semana (ISO date)',
  })
  @IsOptional()
  @IsDateString()
  weekOf?: string;
}

export class WeekWorkoutsResponseDto {
  @ApiProperty({ example: '2026-08-10' })
  weekStart!: string;

  @ApiProperty({ type: [WorkoutDto] })
  workouts!: WorkoutDto[];
}

export class StartWorkoutSessionDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  workoutId!: string;
}

export class WorkoutSessionDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  workoutId!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ example: 'active' })
  status!: string;

  @ApiProperty()
  startedAt!: string;

  @ApiPropertyOptional({ nullable: true })
  finishedAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  durationMinutes!: number | null;

  @ApiPropertyOptional({ nullable: true })
  calories!: number | null;

  @ApiProperty()
  xpEarned!: number;
}

export class WorkoutHistoryItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  workoutId!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  when!: string;

  @ApiProperty()
  meta!: string;

  @ApiProperty()
  xpEarned!: number;
}

export class WorkoutHistoryResponseDto {
  @ApiProperty({ type: [WorkoutHistoryItemDto] })
  data!: WorkoutHistoryItemDto[];
}

export class WorkoutSummaryDto {
  @ApiProperty({ format: 'uuid' })
  sessionId!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  durationMinutes!: number;

  @ApiProperty()
  calories!: number;

  @ApiProperty()
  xpEarned!: number;

  @ApiProperty()
  finishedAt!: string;
}
