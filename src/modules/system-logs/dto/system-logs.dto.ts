import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SystemLogLevel } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class ListSystemLogsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: SystemLogLevel })
  @IsOptional()
  @IsEnum(SystemLogLevel)
  level?: SystemLogLevel;

  @ApiPropertyOptional({ example: 'http' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  category?: string;

  @ApiPropertyOptional({ example: 'KYC' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
}

export class SystemLogDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: SystemLogLevel })
  level!: SystemLogLevel;

  @ApiProperty()
  category!: string;

  @ApiPropertyOptional({ nullable: true })
  action!: string | null;

  @ApiProperty()
  message!: string;

  @ApiPropertyOptional({ nullable: true })
  requestId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  method!: string | null;

  @ApiPropertyOptional({ nullable: true })
  path!: string | null;

  @ApiPropertyOptional({ nullable: true })
  statusCode!: number | null;

  @ApiPropertyOptional({ nullable: true })
  actorUserId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  actorEmail!: string | null;

  @ApiPropertyOptional({ nullable: true })
  ip!: string | null;

  @ApiPropertyOptional({ nullable: true })
  resource!: string | null;

  @ApiPropertyOptional({ nullable: true })
  resourceId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  metadata!: unknown;

  @ApiProperty()
  createdAt!: string;
}

export class SystemLogListResponseDto {
  @ApiProperty({ type: [SystemLogDto] })
  data!: SystemLogDto[];

  @ApiProperty()
  meta!: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
