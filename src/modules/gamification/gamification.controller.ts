import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import {
  AchievementsResponseDto,
  GamificationMeDto,
} from './dto/gamification.dto';
import { GamificationService } from './gamification.service';

@ApiTags('gamification')
@Auth()
@Controller('gamification')
export class GamificationController {
  constructor(private readonly gamificationService: GamificationService) {}

  @Get('me')
  @ApiOperation({ summary: 'level, xp, xpGoal, streak' })
  @ApiOkResponse({ type: GamificationMeDto })
  me() {
    return this.gamificationService.notImplemented('me');
  }

  @Get('achievements')
  @ApiOperation({ summary: 'Badges + unlocked' })
  @ApiOkResponse({ type: AchievementsResponseDto })
  achievements() {
    return this.gamificationService.notImplemented('achievements');
  }
}
