import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthRoles } from '../../../common/decorators/auth-roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../auth/types/auth.types';
import {
  OrganizerCheckoutDto,
  PublishCheckoutDto,
  SaveCheckoutDraftDto,
} from './dto/checkout.dto';
import { OrganizerCheckoutService } from './organizer-checkout.service';

@ApiTags('organizer-checkout')
@AuthRoles(Role.ORGANIZER)
@Controller('organizer/events/:eventId/checkout')
export class OrganizerCheckoutController {
  constructor(private readonly checkoutService: OrganizerCheckoutService) {}

  @Get()
  @ApiOperation({ summary: 'Checkout builder do evento (rascunho + prévia)' })
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @ApiOkResponse({ type: OrganizerCheckoutDto })
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId') eventId: string,
  ) {
    return this.checkoutService.getOrganizerCheckout(user, eventId);
  }

  @Post('draft')
  @ApiOperation({ summary: 'Salvar rascunho do checkout' })
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @ApiOkResponse({ type: OrganizerCheckoutDto })
  saveDraft(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId') eventId: string,
    @Body() dto: SaveCheckoutDraftDto,
  ) {
    return this.checkoutService.saveDraft(user, eventId, dto);
  }

  @Post('discard')
  @ApiOperation({ summary: 'Descartar rascunho e voltar à versão publicada' })
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @ApiOkResponse({ type: OrganizerCheckoutDto })
  discard(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId') eventId: string,
  ) {
    return this.checkoutService.discardDraft(user, eventId);
  }

  @Post('publish')
  @ApiOperation({ summary: 'Publicar rascunho do checkout' })
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @ApiCreatedResponse({ type: OrganizerCheckoutDto })
  publish(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId') eventId: string,
    @Body() dto: PublishCheckoutDto,
  ) {
    return this.checkoutService.publish(user, eventId, dto);
  }

  @Post('versions/:versionId/restore')
  @ApiOperation({ summary: 'Restaurar uma versão para o rascunho' })
  @ApiParam({ name: 'eventId', format: 'uuid' })
  @ApiParam({ name: 'versionId', format: 'uuid' })
  @ApiOkResponse({ type: OrganizerCheckoutDto })
  restore(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId') eventId: string,
    @Param('versionId') versionId: string,
  ) {
    return this.checkoutService.restoreVersion(user, eventId, versionId);
  }
}
