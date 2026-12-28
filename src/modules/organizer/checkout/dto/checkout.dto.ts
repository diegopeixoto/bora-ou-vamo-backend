import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsObject, IsString, MaxLength } from 'class-validator';

export class SaveCheckoutDraftDto {
  @ApiProperty({ description: 'Configuração completa do rascunho' })
  @IsObject()
  draft!: Record<string, unknown>;
}

export class PublishCheckoutDto {
  @ApiProperty({ example: 'Fotos oficiais no checkout' })
  @IsString()
  @MaxLength(80)
  name!: string;
}

export class CheckoutChangeDto {
  @ApiProperty()
  key!: string;

  @ApiProperty()
  label!: string;
}

export class CheckoutLotPreviewDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  number!: number;

  @ApiPropertyOptional({ nullable: true })
  name!: string | null;

  @ApiProperty()
  priceCents!: number;

  @ApiPropertyOptional({ nullable: true })
  endsAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  totalVacancies!: number | null;

  @ApiProperty()
  soldCount!: number;
}

export class CheckoutPreviewDto {
  @ApiProperty({ format: 'uuid' })
  eventId!: string;

  @ApiProperty()
  slug!: string;

  @ApiProperty()
  title!: string;

  @ApiPropertyOptional({ nullable: true })
  coverUrl!: string | null;

  @ApiProperty()
  startsAt!: string;

  @ApiPropertyOptional({ nullable: true })
  startTime!: string | null;

  @ApiProperty()
  city!: string;

  @ApiProperty()
  state!: string;

  @ApiPropertyOptional({ nullable: true })
  place!: string | null;

  @ApiProperty()
  priceCents!: number;

  @ApiProperty()
  confirmedCount!: number;

  @ApiPropertyOptional({ nullable: true })
  remainingSpots!: number | null;

  @ApiProperty()
  allowCoupons!: boolean;

  @ApiProperty()
  acceptPix!: boolean;

  @ApiProperty()
  acceptCard!: boolean;

  @ApiProperty()
  acceptBoleto!: boolean;

  @ApiProperty({ example: 3 })
  maxCardInstallments!: number;

  @ApiPropertyOptional({ type: CheckoutLotPreviewDto, nullable: true })
  currentLot!: CheckoutLotPreviewDto | null;

  @ApiPropertyOptional({ type: CheckoutLotPreviewDto, nullable: true })
  nextLot!: CheckoutLotPreviewDto | null;

  @ApiProperty({ type: [String] })
  distanceLabels!: string[];
}

export class CheckoutVersionDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  changeSummary!: string;

  @ApiProperty()
  publishedAt!: string;

  @ApiProperty()
  publishedByName!: string;

  @ApiPropertyOptional({ nullable: true })
  conversionBefore!: number | null;

  @ApiPropertyOptional({ nullable: true })
  conversionAfter!: number | null;

  @ApiProperty()
  visits!: number;

  @ApiProperty()
  isLive!: boolean;

  @ApiProperty()
  snapshot!: Record<string, unknown>;
}

export class OrganizerCheckoutDto {
  @ApiProperty({ format: 'uuid' })
  eventId!: string;

  @ApiProperty({ description: 'Identificador público imprevisível do checkout' })
  publicToken!: string;

  @ApiProperty()
  active!: boolean;

  @ApiProperty()
  draft!: Record<string, unknown>;

  @ApiPropertyOptional({ nullable: true })
  published!: Record<string, unknown> | null;

  @ApiProperty()
  hasUnpublishedChanges!: boolean;

  @ApiProperty({ type: [CheckoutChangeDto] })
  unpublishedChanges!: CheckoutChangeDto[];

  @ApiProperty()
  openCheckouts!: number;

  @ApiProperty({ type: CheckoutPreviewDto })
  preview!: CheckoutPreviewDto;

  @ApiProperty({ type: [CheckoutVersionDto] })
  versions!: CheckoutVersionDto[];
}

export class PublicCheckoutDto {
  @ApiProperty({ type: CheckoutPreviewDto })
  preview!: CheckoutPreviewDto;

  @ApiProperty()
  config!: Record<string, unknown>;

  @ApiProperty({
    description:
      'Gateway do Pix, gateway do cartão e chave pública para tokenizar o cartão no navegador',
  })
  payment!: {
    provider: string;
    /** Provedor que cobra o cartão; define como o navegador tokeniza. */
    cardProvider: string;
    cardPublicKey: string | null;
    boletoAvailable: boolean;
  };

  @ApiProperty({
    type: 'array',
    items: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        label: { type: 'string' },
        priceCents: { type: 'number' },
      },
    },
  })
  distances!: Array<{ id: string; label: string; priceCents: number }>;
}
