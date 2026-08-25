import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RegistrationStatus } from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PaginationMetaDto } from '../../../common/dto/api-response.dto';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { EventListItemDto } from '../../events/dto/events.dto';

export class RegistrationsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: ['upcoming', 'past', 'all'],
    example: 'upcoming',
  })
  @IsOptional()
  @IsString()
  status?: 'upcoming' | 'past' | 'all';
}

export class CreateRegistrationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  eventId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  distanceId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  lotId?: string;

  @ApiPropertyOptional({ example: 'Maria Silva' })
  @IsOptional()
  @IsString()
  emergencyName?: string;

  @ApiPropertyOptional({ example: '+5511988887777' })
  @IsOptional()
  @IsString()
  emergencyPhone?: string;

  @ApiPropertyOptional({ example: 'mãe' })
  @IsOptional()
  @IsString()
  emergencyRelation?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  extraIds?: string[];

  @ApiPropertyOptional({ example: 'M' })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  shirtSize?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  teamName?: string;

  @ApiPropertyOptional({ example: 'O+' })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  bloodType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  estimatedTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  athletePhone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  birthDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  waiverAccepted?: boolean;
}

export class RegistrationDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  eventId!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  distanceId!: string | null;

  @ApiPropertyOptional({ example: '10K', nullable: true })
  distanceLabel!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  lotId!: string | null;

  @ApiProperty({ enum: RegistrationStatus })
  status!: RegistrationStatus;

  @ApiProperty({ example: 12900, description: 'Centavos' })
  pricePaidCents!: number;

  @ApiProperty({ example: 'BV-9F3A2C' })
  qrCode!: string;

  @ApiPropertyOptional({ example: '1247', nullable: true })
  bib!: string | null;

  @ApiPropertyOptional({ nullable: true })
  kitInfo!: string | null;

  @ApiPropertyOptional({ nullable: true })
  emergencyName!: string | null;

  @ApiPropertyOptional({ nullable: true })
  emergencyPhone!: string | null;

  @ApiPropertyOptional({ nullable: true })
  emergencyRelation!: string | null;

  @ApiPropertyOptional({ nullable: true })
  checkedInAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  paidAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  cancelledAt!: string | null;

  @ApiProperty({ example: '2026-08-01T12:00:00.000Z' })
  createdAt!: string;

  @ApiPropertyOptional({ type: EventListItemDto })
  event?: EventListItemDto;
}

export class RegistrationListResponseDto {
  @ApiProperty({ type: [RegistrationDto] })
  data!: RegistrationDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class CancelRegistrationDto {
  @ApiPropertyOptional({ example: 'Desisti da prova' })
  @IsOptional()
  @IsString()
  reason?: string;
}
