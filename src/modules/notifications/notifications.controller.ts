import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import {
  NotificationListResponseDto,
  NotificationsQueryDto,
  UnreadCountResponseDto,
} from './dto/notifications.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@Auth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'Lista de notificações' })
  @ApiOkResponse({ type: NotificationListResponseDto })
  findAll(@Query() _query: NotificationsQueryDto) {
    return this.notificationsService.notImplemented('findAll');
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Contagem de não lidas' })
  @ApiOkResponse({ type: UnreadCountResponseDto })
  unreadCount() {
    return this.notificationsService.notImplemented('unreadCount');
  }
}
