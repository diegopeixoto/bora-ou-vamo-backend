import { ApiPropertyOptional } from '@nestjs/swagger';
import { RefundStatus } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class ListRefundsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: RefundStatus })
  @IsOptional()
  @IsEnum(RefundStatus)
  status?: RefundStatus;

  @ApiPropertyOptional({ description: 'Evento, nome ou e-mail do atleta' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
}

export class AdminRefundRegistrationDto {
  @ApiPropertyOptional({
    description:
      'true = devolve o valor menos a taxa de serviço (regra de quando o atleta desiste). Padrão: integral.',
  })
  @IsOptional()
  @IsBoolean()
  retainServiceFee?: boolean;

  @ApiPropertyOptional({ example: 'Duplicidade de inscrição' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
