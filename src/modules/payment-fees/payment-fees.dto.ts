import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class PaymentFeeRuleDto {
  @ApiPropertyOptional({
    example: 'mercadopago',
    description: 'Provedor de pagamento; sem valor, entra na tabela padrão (pagarme)',
  })
  @IsOptional()
  @Matches(/^[a-z0-9_-]{2,30}$/)
  provider?: string;

  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @ApiPropertyOptional({ example: 2, description: 'Só para cartão' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(24)
  installmentsFrom?: number;

  @ApiPropertyOptional({ example: 6, description: 'Só para cartão' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(24)
  installmentsTo?: number;

  @ApiProperty({ example: 4.1, description: 'Percentual do gateway sobre o total' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(50)
  percent!: number;

  @ApiProperty({ example: 70, description: 'Custo fixo por transação, em centavos' })
  @IsInt()
  @Min(0)
  @Max(100_000)
  fixedCents!: number;

  @ApiPropertyOptional({ example: 2, description: 'Dias após o pagamento para repassar' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(400)
  payoutDelayDays?: number;

  @ApiPropertyOptional({ description: 'false = a plataforma absorve o custo' })
  @IsOptional()
  @IsBoolean()
  chargeBuyer?: boolean;
}

export class UpdatePaymentFeesDto {
  @ApiProperty({ type: [PaymentFeeRuleDto] })
  @IsArray()
  @ArrayMinSize(3)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PaymentFeeRuleDto)
  rules!: PaymentFeeRuleDto[];
}
