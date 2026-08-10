import { Body, Controller, Get, Headers, Param, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { SuccessResponseDto } from '../../common/dto/api-response.dto';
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
  quote(@Body() _dto: PaymentQuoteRequestDto) {
    return this.paymentsService.notImplemented('quote');
  }

  @Post('coupons/validate')
  @Auth()
  @ApiOperation({ summary: 'Validar cupom (mobile checkout)' })
  @ApiOkResponse({ type: ValidateCouponResponseDto })
  validateCoupon(@Body() _dto: ValidateCouponRequestDto) {
    return this.paymentsService.notImplemented('validateCoupon');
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
    @Body() _dto: CheckoutRequestDto,
    @Headers('idempotency-key') _idempotencyKey?: string,
  ) {
    return this.paymentsService.notImplemented('checkout');
  }

  @Get(':id/status')
  @Auth()
  @ApiOperation({ summary: 'Status do pagamento' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: PaymentStatusDto })
  status(@Param('id') _id: string) {
    return this.paymentsService.notImplemented('status');
  }

  @Post('webhooks/:provider')
  @ApiOperation({ summary: 'Webhook do gateway (público)' })
  @ApiParam({ name: 'provider', example: 'stripe' })
  @ApiOkResponse({ type: SuccessResponseDto })
  webhook(@Param('provider') _provider: string, @Body() _body: unknown) {
    return this.paymentsService.notImplemented('webhook');
  }
}
