import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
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
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  CouponDto,
  CouponListResponseDto,
  CreateCouponDto,
  UpdateCouponDto,
} from './dto/organizer.dto';
import { OrganizerService } from './organizer.service';

@ApiTags('organizer-coupons')
@AuthRoles(Role.ORGANIZER)
@Controller('organizer/coupons')
export class OrganizerCouponsController {
  constructor(private readonly organizerService: OrganizerService) {}

  @Get()
  @ApiOperation({ summary: 'Listar cupons da organização' })
  @ApiOkResponse({ type: CouponListResponseDto })
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PaginationQueryDto,
  ) {
    return this.organizerService.listCoupons(user, query);
  }

  @Post()
  @ApiOperation({ summary: 'Criar cupom' })
  @ApiCreatedResponse({ type: CouponDto })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCouponDto,
  ) {
    return this.organizerService.createCoupon(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Atualizar cupom' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: CouponDto })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateCouponDto,
  ) {
    return this.organizerService.updateCoupon(user, id, dto);
  }
}
