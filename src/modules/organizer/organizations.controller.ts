import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthRoles } from '../../common/decorators/auth-roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  BankAccountDto,
  CreateOrganizationDto,
  InviteMemberDto,
  KycStatusResponseDto,
  OrgMemberDto,
  OrganizationDto,
  SubmitKycDto,
  UpdateBankAccountDto,
  UpdateMemberDto,
  UpdateOrganizationDto,
} from './dto/organizer.dto';
import { OrganizerService } from './organizer.service';

@ApiTags('organizations')
@AuthRoles(Role.ORGANIZER)
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizerService: OrganizerService) {}

  @Post()
  @ApiOperation({ summary: 'Criar organização (signup produtor)' })
  @ApiCreatedResponse({ type: OrganizationDto })
  create(@Body() _dto: CreateOrganizationDto) {
    return this.organizerService.createOrganization();
  }

  @Get('me')
  @ApiOperation({ summary: 'Organização do usuário autenticado' })
  @ApiOkResponse({ type: OrganizationDto })
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.organizerService.getMyOrganization(user);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Atualizar dados da organização' })
  @ApiOkResponse({ type: OrganizationDto })
  updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateOrganizationDto,
  ) {
    return this.organizerService.updateMyOrganization(user, dto);
  }

  @Post('me/kyc')
  @ApiOperation({ summary: 'Enviar documentos KYC' })
  @ApiOkResponse({ type: KycStatusResponseDto })
  submitKyc(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SubmitKycDto,
  ) {
    return this.organizerService.submitKyc(user, dto);
  }

  @Get('me/kyc')
  @ApiOperation({ summary: 'Status KYC' })
  @ApiOkResponse({ type: KycStatusResponseDto })
  kycStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.organizerService.kycStatus(user);
  }

  @Get('me/members')
  @ApiOperation({ summary: 'Equipe da organização' })
  @ApiOkResponse({ type: [OrgMemberDto] })
  members(@CurrentUser() user: AuthenticatedUser) {
    return this.organizerService.listMembers(user);
  }

  @Post('me/members')
  @ApiOperation({ summary: 'Convidar membro da equipe' })
  @ApiCreatedResponse({ type: OrgMemberDto })
  inviteMember(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: InviteMemberDto,
  ) {
    return this.organizerService.inviteMember(user, dto);
  }

  @Patch('me/members/:memberId')
  @ApiOperation({ summary: 'Atualizar papel do membro' })
  @ApiParam({ name: 'memberId', format: 'uuid' })
  @ApiOkResponse({ type: OrgMemberDto })
  updateMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('memberId') memberId: string,
    @Body() dto: UpdateMemberDto,
  ) {
    return this.organizerService.updateMember(user, memberId, dto);
  }

  @Get('me/bank-account')
  @ApiOperation({ summary: 'Conta de repasse' })
  @ApiOkResponse({ type: BankAccountDto })
  bankAccount(@CurrentUser() user: AuthenticatedUser) {
    return this.organizerService.getBankAccount(user);
  }

  @Patch('me/bank-account')
  @ApiOperation({ summary: 'Atualizar conta de repasse' })
  @ApiOkResponse({ type: BankAccountDto })
  updateBankAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateBankAccountDto,
  ) {
    return this.organizerService.updateBankAccount(user, dto);
  }
}
