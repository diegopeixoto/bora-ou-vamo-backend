import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional } from 'class-validator';
import { PaginationMetaDto } from '../../../common/dto/api-response.dto';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class WorkoutDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Intervalado 8x400' })
  title!: string;

  @ApiProperty({ example: 'run' })
  type!: string;

  @ApiProperty({ example: '2026-08-10T07:00:00.000Z' })
  scheduledAt!: string;

  @ApiPropertyOptional({ example: 45, description: 'Minutos', nullable: true })
  durationMinutes!: number | null;

  @ApiPropertyOptional({ example: 8.5, description: 'Km', nullable: true })
  distanceKm!: number | null;

  @ApiProperty({ example: 'planned', enum: ['planned', 'done', 'skipped'] })
  status!: string;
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
