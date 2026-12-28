import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CouponType, PaymentMethod, PaymentStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CheckoutBillingAddress {
  @ApiProperty({ example: '40140-110' })
  @IsString()
  @MaxLength(9)
  zipCode!: string;

  @ApiProperty({ example: 'Av. Oceânica' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  street!: string;

  @ApiProperty({ example: '1545' })
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  number!: string;

  @ApiProperty({ example: 'Barra' })
  @IsString()
  @MaxLength(80)
  neighborhood!: string;

  @ApiProperty({ example: 'Salvador' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  city!: string;

  @ApiProperty({ example: 'BA' })
  @IsString()
  @MinLength(2)
  @MaxLength(2)
  state!: string;

  @ApiPropertyOptional({ example: 'Apto 302' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  complement?: string;
}

export class PaymentQuoteRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  eventId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  distanceId!: string;

  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.PIX })
  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @ApiPropertyOptional({ example: 'BORA10' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  couponCode?: string;

  @ApiPropertyOptional({ type: [String], description: 'IDs das ofertas extras' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  extraIds?: string[];

  @ApiPropertyOptional({
    example: 3,
    description: 'Parcelas no cartão: a taxa muda conforme a faixa',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  installments?: number;
}

export class PaymentQuoteResponseDto {
  @ApiProperty({ example: 12900, description: 'Centavos' })
  inscriptionCents!: number;

  @ApiProperty({ example: 1290, description: 'Centavos' })
  discountCents!: number;

  @ApiProperty({
    example: 399,
    description:
      'Taxa do meio de pagamento em centavos (custo do gateway repassado ao comprador)',
  })
  feeCents!: number;

  @ApiProperty({ example: 12009, description: 'Centavos' })
  totalCents!: number;

  @ApiProperty({ example: 'BRL' })
  currency!: string;
}

export class ValidateCouponRequestDto {
  @ApiProperty({ example: 'BORA10' })
  @IsString()
  @MaxLength(40)
  code!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  eventId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  distanceId?: string;
}

export class ValidateCouponResponseDto {
  @ApiProperty({ example: true })
  ok!: boolean;

  @ApiProperty({ example: 'BORA10' })
  code!: string;

  @ApiPropertyOptional({ enum: CouponType, nullable: true })
  type!: CouponType | null;

  @ApiProperty({ example: 1290, description: 'Desconto em centavos' })
  discountCents!: number;

  @ApiPropertyOptional({ example: 'Cupom aplicado', nullable: true })
  message!: string | null;
}

export class CheckoutRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  registrationId!: string;

  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @ApiPropertyOptional({ example: 'BORA10' })
  @IsOptional()
  @IsString()
  couponCode?: string;

  @ApiPropertyOptional({
    description: 'Token do cartão no gateway (quando method=CARD)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cardToken?: string;

  @ApiPropertyOptional({
    example: 'visa',
    description:
      'Bandeira do cartão no gateway (obrigatória quando o cartão é cobrado pelo Mercado Pago)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  cardPaymentMethodId?: string;

  @ApiPropertyOptional({ description: 'Emissor do cartão no gateway' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  cardIssuerId?: string;

  @ApiPropertyOptional({ example: 1, description: 'Parcelas (method=CARD)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  installments?: number;

  @ApiPropertyOptional({ type: CheckoutBillingAddress })
  @IsOptional()
  @ValidateNested()
  @Type(() => CheckoutBillingAddress)
  billingAddress?: CheckoutBillingAddress;

  @ApiPropertyOptional({
    description: 'ID de cartão salvo (quando method=CARD)',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  savedPaymentMethodId?: string;

  @ApiPropertyOptional({ type: [String], description: 'IDs das ofertas extras' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  extraIds?: string[];
}

export class PaymentStatusDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  registrationId!: string;

  @ApiProperty({ enum: PaymentMethod })
  method!: PaymentMethod;

  @ApiProperty({ enum: PaymentStatus })
  status!: PaymentStatus;

  @ApiProperty({ example: 12009 })
  amountCents!: number;

  @ApiProperty({ example: 399 })
  feeCents!: number;

  @ApiProperty({ example: 1290 })
  discountCents!: number;

  @ApiPropertyOptional({ nullable: true })
  pixPayload!: string | null;

  @ApiPropertyOptional({ nullable: true })
  pixExpiresAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  installments!: number | null;

  @ApiPropertyOptional({ nullable: true })
  failureReason!: string | null;

  @ApiPropertyOptional({ nullable: true })
  boletoUrl!: string | null;

  @ApiPropertyOptional({ nullable: true })
  boletoBarcode!: string | null;

  @ApiProperty({ example: '2026-08-01T12:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({ example: '2026-08-01T12:05:00.000Z' })
  updatedAt!: string;
}

export class CheckoutResponseDto extends PaymentStatusDto {
  @ApiPropertyOptional({
    description: 'URL de redirecionamento 3DS / checkout hospedado',
    nullable: true,
  })
  redirectUrl!: string | null;
}

export class SavedPaymentMethodDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'visa' })
  brand!: string;

  @ApiProperty({ example: '4242' })
  last4!: string;

  @ApiProperty({ example: 'RAYAN SILVA' })
  holder!: string;
}
