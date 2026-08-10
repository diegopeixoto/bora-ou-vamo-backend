import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../../common/decorators/auth.decorator';
import { UpdateUserProfileDto, UserProfileDto } from './dto/users.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @Auth()
  @ApiOperation({ summary: 'Perfil completo + stats' })
  @ApiOkResponse({ type: UserProfileDto })
  me() {
    return this.usersService.notImplemented('me');
  }

  @Patch('me')
  @Auth()
  @ApiOperation({ summary: 'Editar perfil' })
  @ApiOkResponse({ type: UserProfileDto })
  updateMe(@Body() _dto: UpdateUserProfileDto) {
    return this.usersService.notImplemented('updateMe');
  }
}
