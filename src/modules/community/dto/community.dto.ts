import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationMetaDto } from '../../../common/dto/api-response.dto';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class FeedAuthorDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  username!: string;

  @ApiPropertyOptional({ nullable: true })
  avatarUrl!: string | null;
}

export class FeedPostDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: FeedAuthorDto })
  author!: FeedAuthorDto;

  @ApiProperty()
  content!: string;

  @ApiPropertyOptional({ nullable: true })
  imageUrl!: string | null;

  @ApiProperty()
  likesCount!: number;

  @ApiProperty()
  commentsCount!: number;

  @ApiProperty()
  likedByMe!: boolean;

  @ApiProperty()
  createdAt!: string;
}

export class FeedListResponseDto {
  @ApiProperty({ type: [FeedPostDto] })
  data!: FeedPostDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class CreateFeedPostDto {
  @ApiProperty({ example: 'Treino concluído 💪' })
  @IsString()
  @MaxLength(2000)
  content!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  imageUrl?: string;
}

export class AthletesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    example: 'rayan',
    description: 'Busca por nome ou username',
  })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({
    example: 'São Paulo',
    description: 'Filtro por cidade',
  })
  @IsOptional()
  @IsString()
  city?: string;
}

export class AthleteCardDto {
  @ApiProperty({
    format: 'uuid',
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
  })
  id!: string;

  @ApiProperty({ example: 'Rayan Silva' })
  name!: string;

  @ApiProperty({ example: 'rayan.silva' })
  username!: string;

  @ApiPropertyOptional({
    nullable: true,
    example: 'https://cdn.boraouvamo.com/avatars/rayan.jpg',
  })
  avatarUrl!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'São Paulo' })
  city!: string | null;

  @ApiProperty({ example: 'Intermediário' })
  level!: string;

  @ApiProperty({ example: 1250 })
  xp!: number;

  @ApiPropertyOptional({ nullable: true, example: 'Corredor de 10K' })
  bio!: string | null;

  @ApiProperty({ example: 4 })
  eventsCount!: number;

  @ApiProperty({ example: 12 })
  trainingsCount!: number;

  @ApiProperty({ example: false })
  following!: boolean;
}

export class AthletesListResponseDto {
  @ApiProperty({
    type: [AthleteCardDto],
    example: [
      {
        id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
        name: 'Rayan Silva',
        username: 'rayan.silva',
        avatarUrl: 'https://cdn.boraouvamo.com/avatars/rayan.jpg',
        city: 'São Paulo',
        level: 'Intermediário',
        xp: 1250,
        following: false,
      },
    ],
  })
  data!: AthleteCardDto[];

  @ApiProperty({
    type: PaginationMetaDto,
    example: { page: 1, limit: 20, total: 1, totalPages: 1 },
  })
  meta!: PaginationMetaDto;
}

export class RankingEntryDto {
  @ApiProperty()
  position!: number;

  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty()
  name!: string;

  @ApiPropertyOptional({ nullable: true })
  avatarUrl!: string | null;

  @ApiProperty()
  xp!: number;

  @ApiProperty()
  isMe!: boolean;
}

export class RankingResponseDto {
  @ApiProperty({ type: [RankingEntryDto] })
  data!: RankingEntryDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class ClubDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiPropertyOptional({ nullable: true })
  city!: string | null;

  @ApiProperty()
  membersCount!: number;

  @ApiProperty()
  joined!: boolean;
}

export class ClubsListResponseDto {
  @ApiProperty({ type: [ClubDto] })
  data!: ClubDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class ChatDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiPropertyOptional({ nullable: true })
  lastMessage!: string | null;

  @ApiPropertyOptional({ nullable: true })
  lastMessageAt!: string | null;

  @ApiProperty()
  unreadCount!: number;
}

export class ChatsListResponseDto {
  @ApiProperty({ type: [ChatDto] })
  data!: ChatDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}
