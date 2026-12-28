import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { AuthRoles } from '../../../common/decorators/auth-roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { extractClientIp } from '../../../common/utils/client-ip';
import { AuthenticatedUser } from '../../auth/types/auth.types';
import { AdminRefundRegistrationDto, ListRefundsQueryDto } from './refunds.dto';
import { RefundsService } from './refunds.service';

@ApiTags('platform-admin')
@AuthRoles(Role.ADMIN)
@Controller('admin')
export class AdminRefundsController {
  constructor(private readonly refundsService: RefundsService) {}

  @Get('reembolsos')
  @ApiOperation({ summary: 'Listar reembolsos (fila, concluídos e falhas)' })
  list(@Query() query: ListRefundsQueryDto) {
    return this.refundsService.listRefunds(query);
  }

  @Post('reembolsos/:id/retry')
  @ApiOperation({ summary: 'Tentar de novo um reembolso que falhou' })
  @ApiParam({ name: 'id', format: 'uuid' })
  retry(@Param('id') id: string) {
    return this.refundsService.retryRefund(id);
  }

  @Post('inscricoes/:id/reembolso')
  @ApiOperation({ summary: 'Cancelar a inscrição e reembolsar o atleta' })
  @ApiParam({ name: 'id', format: 'uuid', description: 'Id da inscrição' })
  refundRegistration(
    @Param('id') id: string,
    @Body() dto: AdminRefundRegistrationDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.refundsService.refundRegistrationByAdmin(
      id,
      dto,
      user,
      extractClientIp(req),
    );
  }
}
