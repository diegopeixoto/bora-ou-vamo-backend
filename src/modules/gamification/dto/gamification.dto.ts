import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class GamificationMeDto {
  @ApiProperty()
  level!: string;

  @ApiProperty()
  xp!: number;

  @ApiProperty()
  xpGoal!: number;

  @ApiProperty()
  streakDays!: number;

  @ApiProperty()
  rankPosition!: number | null;
}

export class AchievementDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  unlocked!: boolean;

  @ApiPropertyOptional({ nullable: true })
  unlockedAt!: string | null;
}

export class AchievementsResponseDto {
  @ApiProperty({ type: [AchievementDto] })
  data!: AchievementDto[];
}
