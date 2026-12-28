import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  DisputeStatus,
  SupportPriority,
  SupportTicketStatus,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export enum OrganizerListStatusFilter {
  ALL = 'ALL',
  ACTIVE = 'ACTIVE',
  IN_REVIEW = 'IN_REVIEW',
  SUSPENDED = 'SUSPENDED',
  REJECTED = 'REJECTED',
}

export enum FinanceGroupBy {
  ORGANIZATION = 'organization',
  EVENT = 'event',
}

export class ListOrganizersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: OrganizerListStatusFilter })
  @IsOptional()
  @IsEnum(OrganizerListStatusFilter)
  status?: OrganizerListStatusFilter;

  @ApiPropertyOptional({ example: 'bora' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class ListEventsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'PUBLISHED' })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({ example: 'night run' })
  @IsOptional()
  @IsString()
  q?: string;
}

/**
 * Query das listagens de inscrições, repasses, disputas e suporte.
 * Precisa ser uma classe: com um tipo de interseção o ValidationPipe não
 * converte `page`/`limit` e o Prisma recusa `take` como string.
 */
export class OpsListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'OPEN' })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({ example: 'night run' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class FinanceQueryDto extends PaginationQueryDto {
  @ApiProperty({ enum: FinanceGroupBy })
  @IsEnum(FinanceGroupBy)
  groupBy!: FinanceGroupBy;
}

export class SearchQueryDto {
  @ApiProperty({ example: 'night run' })
  @IsString()
  @MinLength(1)
  q!: string;
}

export class SuspendOrganizerDto {
  @ApiProperty({ example: 'Suspeita de fraude / documentos inconsistentes' })
  @IsString()
  @MinLength(5)
  reason!: string;
}

export class RejectEventDto {
  @ApiProperty({
    example: 'Complete o endereço do local e revise as categorias antes de reenviar.',
  })
  @IsString()
  @MinLength(5)
  reason!: string;
}

export class SetFeeDto {
  @ApiProperty({ example: 8, minimum: 0, maximum: 100 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  percent!: number;
}

export class UpdateSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  require2fa?: boolean;

  @ApiPropertyOptional({ example: 8 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(168)
  sessionHours?: number;

  @ApiPropertyOptional({ example: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(50)
  lockoutAfterFailures?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  adminEmailDomainOnly?: boolean;

  @ApiPropertyOptional({ example: 'boraouvamo.com.br' })
  @IsOptional()
  @IsString()
  @MinLength(3)
  adminEmailDomain?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  notifyNewDeviceEmail?: boolean;
}

export class UpdateDisputeDto {
  @ApiProperty({ enum: DisputeStatus })
  @IsEnum(DisputeStatus)
  status!: DisputeStatus;

  @ApiPropertyOptional({ example: 'Estorno parcial aprovado' })
  @IsOptional()
  @IsString()
  note?: string;
}

export class UpdateSupportDto {
  @ApiPropertyOptional({ enum: SupportTicketStatus })
  @IsOptional()
  @IsEnum(SupportTicketStatus)
  status?: SupportTicketStatus;

  @ApiPropertyOptional({ enum: SupportPriority })
  @IsOptional()
  @IsEnum(SupportPriority)
  priority?: SupportPriority;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  assignedAdminId?: string | null;
}

export class ApproveKycWithFeeDto {
  @ApiPropertyOptional({ example: 8, minimum: 0, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  platformFeePercent?: number;
}
