import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EventModality } from '@prisma/client';
import { ArrayMinSize, IsArray, IsEnum, IsString } from 'class-validator';
import { SuccessResponseDto } from '../../../common/dto/api-response.dto';

export class OnboardingModalitiesDto {
  @ApiProperty({
    enum: EventModality,
    isArray: true,
    example: [EventModality.ROAD_RUN, EventModality.TRAIL],
  })
  @IsArray()
  @ArrayMinSize(1)
  @IsEnum(EventModality, { each: true })
  modalities!: EventModality[];
}

export class OnboardingGoalDto {
  @ApiProperty({
    example: 'completar_primeira_10k',
    description: 'Código do objetivo escolhido no app',
  })
  @IsString()
  goal!: string;
}

export class OnboardingCompleteResponseDto extends SuccessResponseDto {
  @ApiProperty({ example: true })
  onboardingDone!: boolean;
}
