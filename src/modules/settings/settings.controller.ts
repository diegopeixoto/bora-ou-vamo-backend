import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import {
  SettingsResponseDto,
  UpdateAppSettingsDto,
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
  getSettings() {
    return this.settingsService.notImplemented('getSettings');
  }

  @Patch('app')
  @ApiOperation({ summary: 'Atualizar prefs do app' })
  @ApiOkResponse({ type: SettingsResponseDto })
  updateApp(@Body() _dto: UpdateAppSettingsDto) {
    return this.settingsService.notImplemented('updateApp');
  }
}
