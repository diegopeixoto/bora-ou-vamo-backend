import { applyDecorators, UseGuards } from '@nestjs/common';
import { ApiForbiddenResponse } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { RolesGuard } from '../guards/roles.guard';
import { Auth } from './auth.decorator';
import { Roles } from './roles.decorator';

export function AuthRoles(...roles: Role[]) {
  return applyDecorators(
    Auth(),
    Roles(...roles),
    UseGuards(RolesGuard),
    ApiForbiddenResponse({ description: 'Forbidden' }),
  );
}
