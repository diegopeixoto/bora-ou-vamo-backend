import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  SettingsResponseDto,
  UpdateAppSettingsDto,
  UpdateNotificationSettingsDto,
  UpdatePrivacySettingsDto,
} from './dto/settings.dto';
import { SettingsService } from './settings.service';

@ApiTags('settings')
@Auth()
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Prefs app + notificação + privacy' })
  @ApiOkResponse({ type: SettingsResponseDto })
  getSettings(@CurrentUser() user: AuthenticatedUser) {
    return this.settingsService.getSettings(user);
  }

  @Patch('app')
  @ApiOperation({ summary: 'Atualizar prefs do app' })
  @ApiOkResponse({ type: SettingsResponseDto })
  updateApp(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateAppSettingsDto,
  ) {
    return this.settingsService.updateApp(user, dto);
  }

  @Patch('notifications')
  @ApiOperation({ summary: 'Atualizar prefs de notificação' })
  @ApiOkResponse({ type: SettingsResponseDto })
  updateNotifications(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateNotificationSettingsDto,
  ) {
    return this.settingsService.updateNotifications(user, dto);
  }

  @Patch('privacy')
  @ApiOperation({ summary: 'Atualizar prefs de privacidade' })
  @ApiOkResponse({ type: SettingsResponseDto })
  updatePrivacy(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePrivacySettingsDto,
  ) {
    return this.settingsService.updatePrivacy(user, dto);
  }
}
