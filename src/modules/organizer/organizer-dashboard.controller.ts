import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthRoles } from '../../common/decorators/auth-roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { DashboardKpisDto } from './dto/organizer.dto';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { OrganizerService } from './organizer.service';

@ApiTags('organizer-dashboard')
@AuthRoles(Role.ORGANIZER)
@Controller('organizer/dashboard')
export class OrganizerDashboardController {
  constructor(private readonly organizerService: OrganizerService) {}

  @Get()
  @ApiOperation({
    summary: 'KPIs do painel (inscrições, receita, eventos ativos, conversão)',
  })
  @ApiOkResponse({ type: DashboardKpisDto })
  summary(@CurrentUser() user: AuthenticatedUser) {
    return this.organizerService.dashboardSummary(user);
  }
}
