import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { PaginationMetaDto } from '../../../common/dto/api-response.dto';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { EventListItemDto } from '../../events/dto/events.dto';

export class SearchQueryDto extends PaginationQueryDto {
  @ApiProperty({ example: 'corrida sp' })
  @IsString()
  q!: string;

  @ApiPropertyOptional({
    enum: ['all', 'events', 'athletes', 'clubs'],
    example: 'events',
  })
  @IsOptional()
  @IsString()
  type?: 'all' | 'events' | 'athletes' | 'clubs';
}

export class SearchSuggestQueryDto {
  @ApiProperty({ example: 'cor' })
  @IsString()
  q!: string;
}

export class SearchAthleteHitDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  username!: string;

  @ApiPropertyOptional({ nullable: true })
  avatarUrl!: string | null;

  @ApiPropertyOptional({ nullable: true })
  city!: string | null;
}

export class SearchClubHitDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiPropertyOptional({ nullable: true })
  city!: string | null;

  @ApiProperty()
  membersCount!: number;
}

export class SearchResponseDto {
  @ApiProperty({ type: [EventListItemDto] })
  events!: EventListItemDto[];

  @ApiProperty({ type: [SearchAthleteHitDto] })
  athletes!: SearchAthleteHitDto[];

  @ApiProperty({ type: [SearchClubHitDto] })
  clubs!: SearchClubHitDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class SearchSuggestResponseDto {
  @ApiProperty({ type: [String], example: ['Corrida Noturna', 'Corsa Club'] })
  suggestions!: string[];
}
