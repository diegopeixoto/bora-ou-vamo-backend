import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { PublicCheckoutDto } from '../organizer/checkout/dto/checkout.dto';
import {
  PublicCheckoutPurchaseRequestDto,
  PublicCheckoutQuoteRequestDto,
} from './dto/public-checkout.dto';
import { PublicCheckoutService } from './public-checkout.service';

@ApiTags('public-checkout')
@Controller('checkouts')
export class PublicCheckoutController {
  constructor(private readonly publicCheckout: PublicCheckoutService) {}

  @Get(':token')
  @ApiOperation({ summary: 'Oferta pública do checkout (sem login)' })
  @ApiParam({ name: 'token' })
  @ApiOkResponse({ type: PublicCheckoutDto })
  get(@Param('token') token: string) {
    return this.publicCheckout.getByToken(token);
  }

  @Post(':token/quote')
  @ApiOperation({ summary: 'Recalcular valores no servidor (sem login)' })
  quote(
    @Param('token') token: string,
    @Body() dto: PublicCheckoutQuoteRequestDto,
  ) {
    return this.publicCheckout.quote(token, dto);
  }

  @Post(':token/purchases')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Criar pedido público (sem login)' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID único por tentativa de compra',
  })
  purchase(
    @Param('token') token: string,
    @Body() dto: PublicCheckoutPurchaseRequestDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.publicCheckout.purchase(token, dto, idempotencyKey);
  }

  @Get(':token/purchases/:paymentId')
  @ApiOperation({ summary: 'Status do pedido público (chave de acesso)' })
  purchaseStatus(
    @Param('token') token: string,
    @Param('paymentId') paymentId: string,
    @Query('k') accessKey?: string,
  ) {
    return this.publicCheckout.purchaseStatus(token, paymentId, accessKey);
  }
}
