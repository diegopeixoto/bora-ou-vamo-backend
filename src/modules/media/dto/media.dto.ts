import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class CreateUploadUrlDto {
  @ApiProperty({ example: 'image/jpeg' })
  @IsString()
  contentType!: string;

  @ApiProperty({
    enum: ['avatar', 'event_cover', 'feed', 'kyc', 'generic'],
    example: 'avatar',
  })
  @IsIn(['avatar', 'event_cover', 'feed', 'kyc', 'generic'])
  purpose!: string;

  @ApiPropertyOptional({ example: 2_097_152, description: 'Bytes' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20_971_520)
  maxBytes?: number;
}

export class UploadUrlResponseDto {
  @ApiProperty({ format: 'uuid' })
  uploadId!: string;

  @ApiProperty({ example: 'https://s3.example.com/presigned-put' })
  uploadUrl!: string;

  @ApiProperty({ example: 'https://cdn.example.com/media/xxx.jpg' })
  publicUrl!: string;

  @ApiProperty({ example: '2026-08-08T12:20:00.000Z' })
  expiresAt!: string;
}

export class ConfirmUploadDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  uploadId!: string;
}

export class ConfirmUploadResponseDto {
  @ApiProperty({ format: 'uuid' })
  mediaId!: string;

  @ApiProperty()
  publicUrl!: string;
}
