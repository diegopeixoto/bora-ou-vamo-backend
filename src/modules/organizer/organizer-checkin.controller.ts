import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthRoles } from '../../common/decorators/auth-roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  CheckInManualDto,
  CheckInProgressDto,
  CheckInQrDto,
  CheckInResultDto,
} from './dto/organizer.dto';
import { OrganizerService } from './organizer.service';

@ApiTags('organizer-checkin')
@AuthRoles(Role.ORGANIZER)
@Controller('organizer/events/:eventId/check-in')
export class OrganizerCheckinController {
  constructor(private readonly organizerService: OrganizerService) {}

  @Get('progress')
  @ApiOperation({ summary: 'Progresso de check-in do evento' })
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @ApiOkResponse({ type: CheckInProgressDto })
  progress(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId') eventId: string,
  ) {
    return this.organizerService.checkInProgress(user, eventId);
  }

  @Post('qr')
  @ApiOperation({ summary: 'Validar QR e realizar check-in' })
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @ApiOkResponse({ type: CheckInResultDto })
  byQr(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId') eventId: string,
    @Body() dto: CheckInQrDto,
  ) {
    return this.organizerService.checkInByQr(user, eventId, dto);
  }

  @Post('manual')
  @ApiOperation({ summary: 'Check-in manual (nome/CPF/peito)' })
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @ApiOkResponse({ type: CheckInResultDto })
  manual(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId') eventId: string,
    @Body() dto: CheckInManualDto,
  ) {
    return this.organizerService.checkInManual(user, eventId, dto);
  }
}
