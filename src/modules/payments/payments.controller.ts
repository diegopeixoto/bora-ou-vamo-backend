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
  @ApiOperation({ summary: 'Webhook do gateway (público)' })
  @ApiParam({ name: 'provider', example: 'stripe' })
  @ApiOkResponse({ type: SuccessResponseDto })
  webhook(@Param('provider') provider: string, @Body() body: unknown) {
    return this.paymentsService.webhook(provider, body);
  }
}
