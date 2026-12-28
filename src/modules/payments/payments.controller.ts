import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { SuccessResponseDto } from '../../common/dto/api-response.dto';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  CheckoutRequestDto,
  CheckoutResponseDto,
  PaymentQuoteRequestDto,
  PaymentQuoteResponseDto,
  PaymentStatusDto,
  ValidateCouponRequestDto,
  ValidateCouponResponseDto,
} from './dto/payments.dto';
import { PaymentsService } from './payments.service';

@ApiTags('payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('quote')
  @Auth()
  @ApiOperation({
    summary: 'Calcular composição de preço (centavos + piso taxa)',
  })
  @ApiOkResponse({ type: PaymentQuoteResponseDto })
  quote(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PaymentQuoteRequestDto,
  ) {
    return this.paymentsService.quote(user, dto);
  }

  @Post('coupons/validate')
  @Auth()
  @ApiOperation({ summary: 'Validar cupom (mobile checkout)' })
  @ApiOkResponse({ type: ValidateCouponResponseDto })
  validateCoupon(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ValidateCouponRequestDto,
  ) {
    return this.paymentsService.validateCoupon(user, dto);
  }

  @Post('checkout')
  @Auth()
  @ApiOperation({ summary: 'Iniciar pagamento (PIX/cartão/boleto)' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID único por tentativa de checkout',
  })
  @ApiCreatedResponse({ type: CheckoutResponseDto })
  checkout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CheckoutRequestDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.paymentsService.checkout(user, dto, idempotencyKey);
  }

  @Get(':id/status')
  @Auth()
  @ApiOperation({ summary: 'Status do pagamento' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: PaymentStatusDto })
  status(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.paymentsService.status(user, id);
  }

  @Post('webhooks/:provider')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Webhook do gateway — "pagarme" usa Basic auth e "mercadopago" o header x-signature, ambos reconsultam o pedido; "sandbox" só fora de produção; demais exigem HMAC',
  })
  @ApiParam({ name: 'provider', example: 'pagarme' })
  @ApiHeader({
    name: 'X-Webhook-Signature',
    required: false,
    description:
      'HMAC-SHA256(rawBody, PAYMENT_WEBHOOK_SECRET) em hex — obrigatório para providers reais',
  })
  @ApiOkResponse({ type: SuccessResponseDto })
  webhook(
    @Param('provider') provider: string,
    @Body() body: unknown,
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-webhook-signature') signature?: string,
  ) {
    return this.paymentsService.webhook(
      provider,
      body,
      req.rawBody,
      signature,
      req.headers,
      req.query as Record<string, unknown>,
    );
  }
}
