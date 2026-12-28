import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { AuthRoles } from '../../common/decorators/auth-roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { extractClientIp } from '../../common/utils/client-ip';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { UpdatePaymentFeesDto } from './payment-fees.dto';
import { PaymentFeesService } from './payment-fees.service';

@ApiTags('platform-admin')
@AuthRoles(Role.ADMIN)
@Controller('admin/taxas-pagamento')
export class AdminPaymentFeesController {
  constructor(private readonly paymentFees: PaymentFeesService) {}

  @Get()
  @ApiOperation({ summary: 'Taxas e prazos por provedor, meio de pagamento e parcela' })
  async list() {
    return { rules: await this.paymentFees.getRules() };
  }

  @Put()
  @ApiOperation({ summary: 'Substituir a tabela de taxas e prazos' })
  replace(
    @Body() dto: UpdatePaymentFeesDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.paymentFees.replaceRules(dto, user, extractClientIp(req));
  }
}
