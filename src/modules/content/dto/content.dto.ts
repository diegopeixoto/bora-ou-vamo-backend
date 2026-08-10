import { ApiProperty } from '@nestjs/swagger';

export class ContentDocumentDto {
  @ApiProperty({ example: 'terms' })
  slug!: string;

  @ApiProperty({ example: 'Termos de Uso' })
  title!: string;

  @ApiProperty({ example: '1.0.0' })
  version!: string;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  updatedAt!: string;

  @ApiProperty({ description: 'Markdown ou HTML' })
  body!: string;
}

export class HelpArticleDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  category!: string;

  @ApiProperty()
  question!: string;

  @ApiProperty()
  answer!: string;
}

export class HelpResponseDto {
  @ApiProperty({ type: [HelpArticleDto] })
  articles!: HelpArticleDto[];
}
