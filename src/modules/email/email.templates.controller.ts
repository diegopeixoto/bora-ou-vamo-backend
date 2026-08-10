import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthRoles } from '../../common/decorators/auth-roles.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import {
  EmailPreviewResponseDto,
  EmailTemplateDto,
  EmailTemplateListResponseDto,
  PreviewEmailTemplateDto,
  SendTestEmailDto,
  UpdateEmailTemplateDto,
} from './dto/email-template.dto';
import { EmailService } from './email.service';

@ApiTags('platform-admin-emails')
@AuthRoles(Role.ADMIN)
@Controller('admin/emails')
export class EmailTemplatesController {
  constructor(private readonly emailService: EmailService) {}

  @Get()
  @ApiOperation({ summary: 'Listar templates de e-mail do Bora ou Vamo' })
  @ApiOkResponse({ type: EmailTemplateListResponseDto })
  list(@Query() query: PaginationQueryDto) {
    return this.emailService.listTemplates(query);
  }

  @Get(':key')
  @ApiOperation({ summary: 'Obter template por chave' })
  @ApiParam({ name: 'key', example: 'forgot-password' })
  @ApiOkResponse({ type: EmailTemplateDto })
  get(@Param('key') key: string) {
    return this.emailService.getByKey(key);
  }

  @Patch(':key')
  @ApiOperation({ summary: 'Editar assunto/corpo do template' })
  @ApiParam({ name: 'key' })
  @ApiOkResponse({ type: EmailTemplateDto })
  update(@Param('key') key: string, @Body() dto: UpdateEmailTemplateDto) {
    return this.emailService.updateTemplate(key, dto);
  }

  @Post(':key/preview')
  @ApiOperation({ summary: 'Pré-visualizar HTML com header/footer e marcador' })
  @ApiParam({ name: 'key' })
  @ApiOkResponse({ type: EmailPreviewResponseDto })
  preview(@Param('key') key: string, @Body() dto: PreviewEmailTemplateDto) {
    return this.emailService.preview(key, dto);
  }

  @Post(':key/reset')
  @ApiOperation({ summary: 'Restaurar template para o padrão do sistema' })
  @ApiParam({ name: 'key' })
  @ApiOkResponse({ type: EmailTemplateDto })
  reset(@Param('key') key: string) {
    return this.emailService.resetTemplate(key);
  }

  @Post(':key/test')
  @ApiOperation({ summary: 'Enviar e-mail de teste (Resend)' })
  @ApiParam({ name: 'key' })
  sendTest(@Param('key') key: string, @Body() dto: SendTestEmailDto) {
    return this.emailService.sendTest(key, dto.to, {
      variables: dto.variables,
      subject: dto.subject,
      bodyHtml: dto.bodyHtml,
    });
  }
}
