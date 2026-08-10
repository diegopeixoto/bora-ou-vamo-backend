import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { KycStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEmail,
  IsOptional,
  IsString,
  IsUUID,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class AdminKycQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: KycStatus, example: KycStatus.IN_REVIEW })
  @IsOptional()
  @IsString()
  status?: KycStatus;
}

export class RejectedKycDocumentDto {
  @ApiProperty({ example: 'selfie' })
  @IsString()
  @MinLength(2)
  type!: string;

  @ApiProperty({ example: 'Rosto e documento não aparecem nítidos' })
  @IsString()
  @MinLength(5)
  reason!: string;
}

export class RejectKycDto {
  @ApiPropertyOptional({
    example: 'Revise os documentos marcados e reenvie.',
    description: 'Observação geral (opcional se houver documentos reprovados)',
  })
  @IsOptional()
  @IsString()
  reason?: string;

  @ApiPropertyOptional({ type: [RejectedKycDocumentDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RejectedKycDocumentDto)
  rejectedDocuments?: RejectedKycDocumentDto[];
}

export class RegisterAdminDto {
  @ApiProperty({ example: 'Ana Admin' })
  @IsString()
  @MinLength(2)
  name!: string;

  @ApiProperty({ example: 'ana@boraouvamo.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'admin1234', minLength: 8 })
  @IsString()
  @MinLength(8)
  password!: string;
}

export class AdminUserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty({ example: 'ADMIN' })
  role!: string;

  @ApiProperty()
  createdAt!: string;
}

export class AdminUserListResponseDto {
  @ApiProperty({ type: [AdminUserDto] })
  data!: AdminUserDto[];

  @ApiProperty({ example: { page: 1, limit: 20, total: 1, totalPages: 1 } })
  meta!: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export class KycDocumentDto {
  @ApiProperty({ example: 'contrato' })
  type!: string;

  @ApiProperty({ example: 'Contrato social ou MEI' })
  label!: string;

  @ApiProperty({ example: 'contrato-social.pdf' })
  fileName!: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'URL pública para preview (http/https). Null se for arquivo local de teste.',
  })
  url!: string | null;

  @ApiProperty({ example: 'image' })
  kind!: 'image' | 'pdf' | 'other';
}

export class KycReviewItemDto {
  @ApiProperty({ format: 'uuid' })
  organizationId!: string;

  @ApiProperty()
  organizationName!: string;

  @ApiProperty()
  cnpj!: string;

  @ApiProperty()
  email!: string;

  @ApiPropertyOptional({ nullable: true })
  phone!: string | null;

  @ApiPropertyOptional({ nullable: true })
  site!: string | null;

  @ApiPropertyOptional({ nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ nullable: true })
  logoUrl!: string | null;

  @ApiProperty({ enum: KycStatus })
  kycStatus!: KycStatus;

  @ApiPropertyOptional({ nullable: true })
  kycSubmittedAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  kycRejectionReason!: string | null;

  @ApiProperty({ type: [RejectedKycDocumentDto] })
  kycRejectedDocuments!: RejectedKycDocumentDto[];

  @ApiPropertyOptional({ type: [String], nullable: true })
  kycDocumentUrls!: string[] | null;

  @ApiProperty({ type: [KycDocumentDto] })
  kycDocuments!: KycDocumentDto[];

  @ApiProperty()
  ownerName!: string;

  @ApiProperty()
  ownerEmail!: string;

  @ApiPropertyOptional({ nullable: true })
  ownerPhone!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  ownerUserId!: string | null;
}

export class KycReviewListResponseDto {
  @ApiProperty({ type: [KycReviewItemDto] })
  data!: KycReviewItemDto[];

  @ApiProperty({ example: { page: 1, limit: 20, total: 1, totalPages: 1 } })
  meta!: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export class OrganizationIdParamDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  organizationId!: string;
}
