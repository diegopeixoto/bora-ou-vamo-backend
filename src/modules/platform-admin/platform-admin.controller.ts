import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Request, Response } from 'express';
import { AuthRoles } from '../../common/decorators/auth-roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { extractClientIp } from '../../common/utils/client-ip';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  ListSystemLogsQueryDto,
  SystemLogListResponseDto,
} from '../system-logs/dto/system-logs.dto';
import {
  AdminKycQueryDto,
  AdminUserDto,
  AdminUserListResponseDto,
  KycReviewListResponseDto,
  RegisterAdminDto,
  RejectKycDto,
} from './dto/platform-admin.dto';
import {
  ApproveKycWithFeeDto,
  FinanceQueryDto,
  ListEventsQueryDto,
  ListOrganizersQueryDto,
  RejectEventDto,
  SearchQueryDto,
  SetFeeDto,
  SuspendOrganizerDto,
  UpdateDisputeDto,
  UpdateSettingsDto,
  UpdateSupportDto,
} from './dto/platform-admin-ops.dto';
import { ExternalStatusService } from './external-status.service';
import { PlatformAdminOpsService } from './platform-admin-ops.service';
import { PlatformAdminService } from './platform-admin.service';

@ApiTags('platform-admin')
@AuthRoles(Role.ADMIN)
@Controller('admin')
export class PlatformAdminController {
  constructor(
    private readonly platformAdminService: PlatformAdminService,
    private readonly platformAdminOps: PlatformAdminOpsService,
    private readonly externalStatusService: ExternalStatusService,
  ) {}

  @Get('overview')
  @ApiOperation({ summary: 'Visão geral da plataforma (KPIs e filas)' })
  getOverview() {
    return this.platformAdminOps.getOverview();
  }

  @Get('search')
  @ApiOperation({ summary: 'Busca global admin' })
  search(@Query() query: SearchQueryDto) {
    return this.platformAdminOps.globalSearch(query);
  }

  @Get('status')
  @ApiOperation({
    summary: 'Monitorar status da API, Railway e GitLab',
  })
  getExternalStatus() {
    return this.externalStatusService.getSnapshot();
  }

  @Get('logs')
  @ApiTags('platform-admin-logs')
  @ApiOperation({ summary: 'Listar logs e auditoria da plataforma' })
  @ApiOkResponse({ type: SystemLogListResponseDto })
  listLogs(@Query() query: ListSystemLogsQueryDto) {
    return this.platformAdminService.listLogs(query);
  }

  @Get('kyc')
  @ApiOperation({ summary: 'Listar organizações por status KYC' })
  @ApiOkResponse({ type: KycReviewListResponseDto })
  listKyc(@Query() query: AdminKycQueryDto) {
    return this.platformAdminService.listKyc(query);
  }

  @Get('kyc/:organizationId/documents/:index')
  @ApiOperation({
    summary: 'Abrir documento de KYC (streaming autenticado)',
    description:
      'O bucket e privado e nao tem rota publica: o arquivo passa por aqui para que o acesso dependa do guard de admin.',
  })
  @ApiParam({ name: 'organizationId' })
  @ApiParam({ name: 'index', description: 'Indice do documento na listagem' })
  async openKycDocument(
    @Param('organizationId') organizationId: string,
    @Param('index') index: string,
    @Res() res: Response,
  ) {
    const doc = await this.platformAdminService.openKycDocument(
      organizationId,
      Number.parseInt(index, 10),
    );

    res.setHeader('Content-Type', doc.contentType);
    if (doc.contentLength != null) {
      res.setHeader('Content-Length', String(doc.contentLength));
    }
    // inline para o <img>/<iframe> da tela de revisao renderizarem direto
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${doc.fileName.replace(/"/g, '')}"`,
    );
    // documento de identidade nunca deve encostar em cache compartilhado
    res.setHeader('Cache-Control', 'private, no-store');

    doc.body.pipe(res);
  }

  @Post('kyc/:organizationId/approve')
  @ApiOperation({ summary: 'Aprovar KYC da organização (opcional: taxa %)' })
  @ApiParam({ name: 'organizationId', format: 'uuid' })
  approve(
    @Param('organizationId') organizationId: string,
    @Body() dto: ApproveKycWithFeeDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminService.approveKyc(
      organizationId,
      user,
      extractClientIp(req),
      dto?.platformFeePercent,
    );
  }

  @Post('kyc/:organizationId/reject')
  @ApiOperation({ summary: 'Reprovar KYC com motivo' })
  @ApiParam({ name: 'organizationId', format: 'uuid' })
  reject(
    @Param('organizationId') organizationId: string,
    @Body() dto: RejectKycDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminService.rejectKyc(
      organizationId,
      dto,
      user,
      extractClientIp(req),
    );
  }

  @Get('organizadores')
  @ApiOperation({ summary: 'Listar organizadores da plataforma' })
  listOrganizers(@Query() query: ListOrganizersQueryDto) {
    return this.platformAdminOps.listOrganizers(query);
  }

  @Get('organizadores/:id')
  @ApiOperation({ summary: 'Detalhe do organizador' })
  @ApiParam({ name: 'id', format: 'uuid' })
  getOrganizer(@Param('id') id: string) {
    return this.platformAdminOps.getOrganizer(id);
  }

  @Post('organizadores/:id/suspend')
  @ApiOperation({ summary: 'Suspender organizador' })
  @ApiParam({ name: 'id', format: 'uuid' })
  suspendOrganizer(
    @Param('id') id: string,
    @Body() dto: SuspendOrganizerDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminOps.suspendOrganizer(
      id,
      dto,
      user,
      extractClientIp(req),
    );
  }

  @Post('organizadores/:id/unsuspend')
  @ApiOperation({ summary: 'Reativar organizador suspenso' })
  @ApiParam({ name: 'id', format: 'uuid' })
  unsuspendOrganizer(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminOps.unsuspendOrganizer(
      id,
      user,
      extractClientIp(req),
    );
  }

  @Patch('organizadores/:id/fee')
  @ApiOperation({ summary: 'Definir taxa da plataforma do organizador' })
  @ApiParam({ name: 'id', format: 'uuid' })
  setOrganizerFee(
    @Param('id') id: string,
    @Body() dto: SetFeeDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminOps.setOrganizerFee(
      id,
      dto,
      user,
      extractClientIp(req),
    );
  }

  @Get('eventos')
  @ApiOperation({ summary: 'Listar eventos da plataforma' })
  listEvents(@Query() query: ListEventsQueryDto) {
    return this.platformAdminOps.listEvents(query);
  }

  @Get('eventos/:id')
  @ApiOperation({ summary: 'Detalhe do evento da plataforma' })
  @ApiParam({ name: 'id', format: 'uuid' })
  getEvent(@Param('id') id: string) {
    return this.platformAdminOps.getEvent(id);
  }

  @Post('eventos/:id/approve')
  @ApiOperation({ summary: 'Aprovar evento pendente (torna público)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  approveEvent(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminOps.approveEvent(id, user, extractClientIp(req));
  }

  @Post('eventos/:id/reject')
  @ApiOperation({ summary: 'Rejeitar evento pendente (volta para rascunho com motivo)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  rejectEvent(
    @Param('id') id: string,
    @Body() dto: RejectEventDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminOps.rejectEvent(
      id,
      dto.reason,
      user,
      extractClientIp(req),
    );
  }

  @Get('inscricoes')
  @ApiOperation({ summary: 'Listar inscrições e pedidos' })
  listRegistrations(
    @Query() query: PaginationQueryDto & { status?: string; q?: string },
  ) {
    return this.platformAdminOps.listRegistrations(query);
  }

  @Get('financeiro')
  @ApiOperation({ summary: 'Financeiro agregado por organizador ou evento' })
  listFinance(@Query() query: FinanceQueryDto) {
    return this.platformAdminOps.listFinance(query);
  }

  @Get('repasses')
  @ApiOperation({ summary: 'Listar repasses da plataforma' })
  listPayouts(@Query() query: PaginationQueryDto & { status?: string; q?: string }) {
    return this.platformAdminOps.listPayouts(query);
  }

  @Post('repasses/:id/release')
  @ApiOperation({ summary: 'Liberar repasse' })
  @ApiParam({ name: 'id', format: 'uuid' })
  releasePayout(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminOps.releasePayout(id, user, extractClientIp(req));
  }

  @Post('repasses/:id/block')
  @ApiOperation({ summary: 'Bloquear repasse' })
  @ApiParam({ name: 'id', format: 'uuid' })
  blockPayout(
    @Param('id') id: string,
    @Body() dto: SuspendOrganizerDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminOps.blockPayout(
      id,
      dto.reason,
      user,
      extractClientIp(req),
    );
  }

  @Get('disputas')
  @ApiOperation({ summary: 'Listar disputas e estornos' })
  listDisputes(@Query() query: PaginationQueryDto & { status?: string; q?: string }) {
    return this.platformAdminOps.listDisputes(query);
  }

  @Patch('disputas/:id')
  @ApiOperation({ summary: 'Atualizar status da disputa' })
  @ApiParam({ name: 'id', format: 'uuid' })
  updateDispute(
    @Param('id') id: string,
    @Body() dto: UpdateDisputeDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminOps.updateDisputeStatus(
      id,
      dto,
      user,
      extractClientIp(req),
    );
  }

  @Get('suporte')
  @ApiOperation({ summary: 'Listar tickets de suporte' })
  listSupport(
    @Query() query: PaginationQueryDto & { status?: string; q?: string },
  ) {
    return this.platformAdminOps.listSupportTickets(query);
  }

  @Patch('suporte/:id')
  @ApiOperation({ summary: 'Atualizar ticket de suporte' })
  @ApiParam({ name: 'id', format: 'uuid' })
  updateSupport(
    @Param('id') id: string,
    @Body() dto: UpdateSupportDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminOps.updateSupportTicket(
      id,
      dto,
      user,
      extractClientIp(req),
    );
  }

  @Get('configuracoes')
  @ApiOperation({ summary: 'Configurações de segurança da plataforma' })
  getSettings() {
    return this.platformAdminOps.getSettings();
  }

  @Patch('configuracoes')
  @ApiOperation({ summary: 'Atualizar configurações de segurança' })
  updateSettings(
    @Body() dto: UpdateSettingsDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminOps.updateSettings(
      dto,
      user,
      extractClientIp(req),
    );
  }

  @Get('users')
  @ApiOperation({ summary: 'Listar admins da plataforma' })
  @ApiOkResponse({ type: AdminUserListResponseDto })
  listAdmins(@Query() query: PaginationQueryDto) {
    return this.platformAdminService.listAdmins(query);
  }

  @Post('users')
  @ApiOperation({ summary: 'Cadastrar novo admin da plataforma' })
  @ApiCreatedResponse({ type: AdminUserDto })
  registerAdmin(
    @Body() dto: RegisterAdminDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminService.registerAdmin(
      dto,
      user,
      extractClientIp(req),
    );
  }
}
