import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthRoles } from '../../common/decorators/auth-roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  CampaignDto,
  CampaignListResponseDto,
  CreateCampaignDto,
} from './dto/organizer.dto';
import { OrganizerService } from './organizer.service';

@ApiTags('organizer-campaigns')
@AuthRoles(Role.ORGANIZER)
@Controller('organizer/campaigns')
export class OrganizerCampaignsController {
  constructor(private readonly organizerService: OrganizerService) {}

  @Get()
  @ApiOperation({ summary: 'Histórico de comunicações' })
  @ApiOkResponse({ type: CampaignListResponseDto })
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PaginationQueryDto,
  ) {
    return this.organizerService.listCampaigns(user, query);
  }

  @Post()
  @ApiOperation({ summary: 'Criar/agendar campanha (push/e-mail)' })
  @ApiCreatedResponse({ type: CampaignDto })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCampaignDto,
  ) {
    return this.organizerService.createCampaign(user, dto);
  }
}
