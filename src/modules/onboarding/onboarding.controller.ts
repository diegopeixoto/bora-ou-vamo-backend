import { Body, Controller, Post, Put } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { SuccessResponseDto } from '../../common/dto/api-response.dto';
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
  modalities(@Body() _dto: OnboardingModalitiesDto) {
    return this.onboardingService.notImplemented('modalities');
  }

  @Put('goal')
  @ApiOperation({ summary: 'Salvar objetivo' })
  @ApiOkResponse({ type: SuccessResponseDto })
  goal(@Body() _dto: OnboardingGoalDto) {
    return this.onboardingService.notImplemented('goal');
  }

  @Post('complete')
  @ApiOperation({ summary: 'Marcar onboarding como concluído' })
  @ApiOkResponse({ type: OnboardingCompleteResponseDto })
  complete() {
    return this.onboardingService.notImplemented('complete');
  }
}
