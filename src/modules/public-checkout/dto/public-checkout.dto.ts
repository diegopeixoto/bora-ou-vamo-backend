import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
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
import { CheckoutBillingAddress } from '../../payments/dto/payments.dto';

export class PublicCheckoutQuoteRequestDto {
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

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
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

export class PublicCheckoutPurchaseRequestDto {
  @ApiProperty({ example: 'Ana Souza' })
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: 'ana@email.com' })
  @IsEmail()
  @MaxLength(180)
  email!: string;

  @ApiProperty({ example: 'ana@email.com' })
  @IsEmail()
  @MaxLength(180)
  emailConfirmation!: string;

  @ApiProperty({ example: '529.982.247-25' })
  @IsString()
  @MaxLength(14)
  cpf!: string;

  @ApiProperty({ example: '(71) 99999-0000' })
  @IsString()
  @MaxLength(20)
  phone!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  distanceId!: string;

  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  extraIds?: string[];

  @ApiPropertyOptional({ example: 'BORA10' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  couponCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8)
  shirtSize?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  emergencyName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  emergencyPhone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  teamName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8)
  bloodType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  estimatedTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(10)
  birthDate?: string;

  @ApiProperty()
  @IsBoolean()
  waiverAccepted!: boolean;

  @ApiPropertyOptional({
    description:
      'Token do cartão gerado no navegador com a chave pública do gateway (method=CARD)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cardToken?: string;

  @ApiPropertyOptional({
    example: 'visa',
    description:
      'Bandeira do cartão no gateway (obrigatória quando payment.cardProvider é "mercadopago")',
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

  @ApiPropertyOptional({ example: 1 })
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
}
