import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEmail,
  IsObject,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';

export class EmailTemplateDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'forgot-password' })
  key!: string;

  @ApiProperty()
  name!: string;

  @ApiPropertyOptional()
  description!: string | null;

  @ApiProperty()
  subject!: string;

  @ApiProperty({ description: 'HTML interno (sem header/footer)' })
  bodyHtml!: string;

  @ApiProperty({ type: [String] })
  variables!: string[];

  @ApiProperty()
  active!: boolean;

  @ApiProperty()
  updatedAt!: string;
}

export class EmailTemplateListResponseDto {
  @ApiProperty({ type: [EmailTemplateDto] })
  data!: EmailTemplateDto[];

  @ApiProperty({ example: { page: 1, limit: 20, total: 1, totalPages: 1 } })
  meta!: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export class UpdateEmailTemplateDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  subject?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(10)
  bodyHtml?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class PreviewEmailTemplateDto {
  @ApiPropertyOptional({
    description: 'Variáveis para substituir {{nome}}, {{codigo}}, etc.',
    type: 'object',
    additionalProperties: { type: 'string' },
  })
  @IsOptional()
  @IsObject()
  variables?: Record<string, string>;

  @ApiPropertyOptional({ description: 'Assunto override (rascunho no editor)' })
  @IsOptional()
  @IsString()
  subject?: string;

  @ApiPropertyOptional({ description: 'Corpo override (rascunho no editor)' })
  @IsOptional()
  @IsString()
  bodyHtml?: string;
}

export class EmailPreviewResponseDto {
  @ApiProperty()
  subject!: string;

  @ApiProperty()
  html!: string;

  @ApiProperty({ example: 'BV:bora-ou-vamo:otp' })
  marker!: string;
}

export class SendTestEmailDto {
  @ApiProperty({ example: 'admin@admin.com' })
  @IsEmail()
  to!: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: { type: 'string' } })
  @IsOptional()
  @IsObject()
  variables?: Record<string, string>;

  @ApiPropertyOptional({ description: 'Assunto override (rascunho no editor)' })
  @IsOptional()
  @IsString()
  subject?: string;

  @ApiPropertyOptional({ description: 'Corpo override (rascunho no editor)' })
  @IsOptional()
  @IsString()
  bodyHtml?: string;
}

export class ResetEmailTemplateResponseDto {
  @ApiProperty({ type: EmailTemplateDto })
  template!: EmailTemplateDto;
}
