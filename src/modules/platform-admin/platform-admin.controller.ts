import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Request } from 'express';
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
import { ExternalStatusService } from './external-status.service';
import { PlatformAdminService } from './platform-admin.service';

@ApiTags('platform-admin')
@AuthRoles(Role.ADMIN)
@Controller('admin')
export class PlatformAdminController {
  constructor(
    private readonly platformAdminService: PlatformAdminService,
    private readonly externalStatusService: ExternalStatusService,
  ) {}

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

  @Post('kyc/:organizationId/approve')
  @ApiOperation({ summary: 'Aprovar KYC da organização' })
  @ApiParam({ name: 'organizationId', format: 'uuid' })
  approve(
    @Param('organizationId') organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminService.approveKyc(
      organizationId,
      user,
      extractClientIp(req),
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
