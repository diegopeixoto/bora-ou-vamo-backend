import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthRoles } from '../../common/decorators/auth-roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  FinanceSummaryDto,
  PayoutListResponseDto,
} from './dto/organizer.dto';
import { OrganizerService } from './organizer.service';

@ApiTags('organizer-finance')
@AuthRoles(Role.ORGANIZER)
@Controller('organizer/finance')
export class OrganizerFinanceController {
  constructor(private readonly organizerService: OrganizerService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Resumo financeiro (a receber, recebido, taxas)' })
  @ApiOkResponse({ type: FinanceSummaryDto })
  summary(@CurrentUser() user: AuthenticatedUser) {
    return this.organizerService.financeSummary(user);
  }

  @Get('payouts')
  @ApiOperation({ summary: 'Extrato / repasses por evento' })
  @ApiOkResponse({ type: PayoutListResponseDto })
  payouts(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PaginationQueryDto,
  ) {
    return this.organizerService.listPayouts(user, query);
  }
}
