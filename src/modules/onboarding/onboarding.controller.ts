import { Body, Controller, Post, Put } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { SuccessResponseDto } from '../../common/dto/api-response.dto';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  OnboardingCompleteResponseDto,
  OnboardingGoalDto,
  OnboardingModalitiesDto,
} from './dto/onboarding.dto';
import { OnboardingService } from './onboarding.service';

@ApiTags('onboarding')
@Auth()
@Controller('onboarding')
export class OnboardingController {
  constructor(private readonly onboardingService: OnboardingService) {}

  @Put('modalities')
  @ApiOperation({ summary: 'Salvar modalidades preferidas' })
  @ApiOkResponse({ type: SuccessResponseDto })
  modalities(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: OnboardingModalitiesDto,
  ) {
    return this.onboardingService.modalities(user, dto);
  }

  @Put('goal')
  @ApiOperation({ summary: 'Salvar objetivo' })
  @ApiOkResponse({ type: SuccessResponseDto })
  goal(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: OnboardingGoalDto,
  ) {
    return this.onboardingService.goal(user, dto);
  }

  @Post('complete')
  @ApiOperation({ summary: 'Marcar onboarding como concluído' })
  @ApiOkResponse({ type: OnboardingCompleteResponseDto })
  complete(@CurrentUser() user: AuthenticatedUser) {
    return this.onboardingService.complete(user);
  }
}
